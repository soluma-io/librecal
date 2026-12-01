import { describe, expect, it } from "vitest";
import { hashToken } from "@/lib/ids";
import { API_SCOPES, bearerKey, generateApiKey, normalizeScopes, SCOPE_LABELS } from "./keys";

describe("API keys (API-007)", () => {
  it("makes oc_live_ keys with a display prefix and stores only the hash", () => {
    const made = generateApiKey();
    expect(made.key).toMatch(/^oc_live_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{43}$/);
    expect(made.key.startsWith(`${made.prefix}_`)).toBe(true);
    expect(made.hash).toBe(hashToken(made.key));
    expect(made.hash).not.toContain(made.key.slice(17));
  });

  it("never makes the same key twice", () => {
    const keys = new Set(Array.from({ length: 200 }, () => generateApiKey().key));
    expect(keys.size).toBe(200);
  });

  it("reads a bearer key and nothing else", () => {
    const { key } = generateApiKey();
    expect(bearerKey(`Bearer ${key}`)).toBe(key);
    expect(bearerKey(`bearer   ${key}  `)).toBe(key);
    expect(bearerKey(key)).toBeNull();
    expect(bearerKey(`Basic ${key}`)).toBeNull();
    expect(bearerKey("Bearer oc_live_short_x")).toBeNull();
    expect(bearerKey(`Bearer ${key}x`)).toBeNull();
    expect(bearerKey(null)).toBeNull();
  });

  it("keeps known scopes in canonical order and grants all when none are asked for", () => {
    expect(normalizeScopes(["bookings:read", "nope", "profile:read", "bookings:read"])).toEqual(["profile:read", "bookings:read"]);
    expect(normalizeScopes(undefined)).toEqual([...API_SCOPES]);
    expect(normalizeScopes([])).toEqual([...API_SCOPES]);
    expect(normalizeScopes("profile:read")).toEqual([...API_SCOPES]);
    for (const scope of API_SCOPES) expect(SCOPE_LABELS[scope]).toBeTruthy();
  });
});
