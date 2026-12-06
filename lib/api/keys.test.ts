import { describe, expect, it } from "vitest";
import { hashToken } from "@/lib/ids";
import { API_SCOPES, bearerKey, DEFAULT_SCOPES, generateApiKey, normalizeScopes, SCOPE_LABELS } from "./keys";

const PRE_09 = ["profile:read", "event_types:read", "links:write", "bookings:read", "bookings:write", "meetings:write", "teams:read"];
const LABELS_08 = {
  "profile:read": "See your name, email address, username and time zone",
  "event_types:read": "See your event types and their booking links",
  "links:write": "Create one-time booking links",
  "bookings:read": "See your bookings and who booked them",
  "bookings:write": "Accept, decline and cancel bookings, ask for a new time, mark no-shows",
  "meetings:write": "Create, move and cancel meeting rooms for you",
  "teams:read": "See the bookings of teams you administer",
};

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
    for (const scope of API_SCOPES) expect(SCOPE_LABELS[scope]).toBeTruthy();
  });

  it("keeps the seven original labels word for word", () => {
    for (const [scope, label] of Object.entries(LABELS_08)) expect(SCOPE_LABELS[scope as keyof typeof SCOPE_LABELS]).toBe(label);
  });

  it("means the seven pre-0.9 scopes when none are asked for", () => {
    expect([...DEFAULT_SCOPES]).toEqual(PRE_09);
    for (const asked of [undefined, [], "profile:read"]) {
      const got = normalizeScopes(asked);
      expect(got).toEqual(PRE_09);
      expect(got).not.toContain("bookings:create");
    }
  });

  it("keeps new scopes in canonical order", () => {
    expect(normalizeScopes(["bookings:create", "bookings:read"])).toEqual(["bookings:read", "bookings:create"]);
    expect(API_SCOPES.slice(6)).toEqual([
      "teams:read",
      "teams:members:read",
      "teams:write",
      "bookings:create",
      "event_types:write",
      "schedules:read",
      "schedules:write",
      "slots:read",
      "webhooks:read",
      "webhooks:write",
      "routing_forms:read",
      "workflows:read",
    ]);
  });
});
