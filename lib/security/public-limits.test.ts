import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ getEnv: () => ({ TRUSTED_PROXIES: ["10.0.0.0/8", "127.0.0.1/32"] }) }));
vi.mock("@/db/client", () => ({ getDb: () => ({}) }));

const { clientIp, overLocalLimit, PUBLIC_LIMITS, SERVER_WIDE_FACTOR } = await import("./public-limits");
const { runAsTenant } = await import("@/db/tenant");

const h = (xff?: string) => new Headers(xff ? { "x-forwarded-for": xff } : {});

describe("clientIp", () => {
  it("uses the right-most untrusted hop, so a spoofed left-most value is ignored", () => {
    expect(clientIp(h("1.2.3.4, 203.0.113.9, 10.0.0.2"))).toBe("203.0.113.9");
  });

  it("keys on the nearest hop when every hop is trusted, and 'unknown' without a header", () => {
    expect(clientIp(h("10.0.0.2"))).toBe("10.0.0.2");
    expect(clientIp(h())).toBe("unknown");
  });
});

describe("overLocalLimit", () => {
  it("allows up to the limit per window, then blocks until the window resets", () => {
    const { max, windowMs } = PUBLIC_LIMITS.slots;
    const results = Array.from({ length: max + 1 }, () => overLocalLimit("slots", "203.0.113.5", 1000));
    expect(results.slice(0, max).every((r) => r === false)).toBe(true);
    expect(results[max]).toBe(true);
    expect(overLocalLimit("slots", "203.0.113.6", 1000)).toBe(false); // other clients unaffected
    expect(overLocalLimit("slots", "203.0.113.5", 1000 + windowMs)).toBe(false);
  });
});

describe("overLocalLimit per organization (ADR-0023)", () => {
  it("counts each organization apart, and one address across all of them up to SERVER_WIDE_FACTOR times", async () => {
    const { max } = PUBLIC_LIMITS.slots;
    const ip = "198.51.100.7";
    const now = 5_000_000;
    const hits = (org: string, n: number) => runAsTenant(org, () => Array.from({ length: n }, () => overLocalLimit("slots", ip, now)));
    // Organization A uses up its own allowance; B's is untouched.
    expect((await hits("org_a", max)).some(Boolean)).toBe(false);
    expect((await hits("org_a", 1))[0]).toBe(true);
    expect((await hits("org_b", 1))[0]).toBe(false);
    // Spreading over more organizations stops at the server-wide allowance.
    const spread: boolean[] = [];
    for (let i = 0; spread.length < max * SERVER_WIDE_FACTOR; i++) spread.push(...(await hits(`org_${i + 2}`, max - 1)));
    expect(spread.slice(-1)[0]).toBe(true);
  });
});
