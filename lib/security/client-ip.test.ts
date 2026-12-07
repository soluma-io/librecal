import { describe, expect, it } from "vitest";
import { resolveClientIp } from "./client-ip";

const trusted = ["10.0.0.0/8", "127.0.0.1/32"];
const h = (xff?: string) => new Headers(xff ? { "x-forwarded-for": xff } : {});

describe("resolveClientIp", () => {
  it("takes the right-most untrusted hop, so a spoofed left-most value is ignored", () => {
    expect(resolveClientIp(h("1.2.3.4, 203.0.113.9, 10.0.0.2"), trusted)).toBe("203.0.113.9");
  });

  it("falls back to the nearest hop when every hop is trusted", () => {
    expect(resolveClientIp(h("10.0.0.2"), trusted)).toBe("10.0.0.2");
  });

  it("is null without the header", () => {
    expect(resolveClientIp(h(), trusted)).toBeNull();
    expect(resolveClientIp(null, trusted)).toBeNull();
  });
});
