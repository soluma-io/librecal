import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashToken } from "@/lib/ids";
import { API_SCOPES, bearerToken, generateAppSecret, normalizeScopes, parseAppToken, SCOPE_LABELS } from "./keys";

const LABELS_08 = {
  "profile:read": "See your name, email address, username and time zone",
  "event_types:read": "See your event types and their booking links",
  "links:write": "Create one-time booking links",
  "bookings:read": "See your bookings and who booked them",
  "bookings:write": "Accept, decline and cancel bookings, ask for a new time, mark no-shows",
  "meetings:write": "Create, move and cancel meeting rooms for you",
  "teams:read": "See the teams you manage and their bookings",
};

describe("app secrets", () => {
  it("makes mp_app_<appId>_<secret> tokens and stores only the hash of the secret", () => {
    const appId = randomUUID();
    const made = generateAppSecret(appId);
    expect(made.token).toMatch(new RegExp(`^mp_app_${appId}_[A-Za-z0-9_-]{43}$`));
    const parsed = parseAppToken(made.token)!;
    expect(parsed.appId).toBe(appId);
    expect(made.hash).toBe(hashToken(parsed.secret));
    expect(made.hash).not.toContain(parsed.secret);
  });

  it("still reads secrets issued before the rename, with the lc_app_ prefix", () => {
    const appId = randomUUID();
    const secret = "s".repeat(43);
    expect(parseAppToken(`lc_app_${appId}_${secret}`)).toEqual({ appId, secret });
    expect(bearerToken(`Bearer lc_app_${appId}_${secret}`)).toBe(`lc_app_${appId}_${secret}`);
    expect(parseAppToken(`xx_app_${appId}_${secret}`)).toBeNull();
  });

  it("never makes the same secret twice", () => {
    const appId = randomUUID();
    const tokens = new Set(Array.from({ length: 200 }, () => generateAppSecret(appId).token));
    expect(tokens.size).toBe(200);
  });

  it("reads a bearer app token and nothing else", () => {
    const { token } = generateAppSecret(randomUUID());
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    expect(bearerToken(`bearer   ${token}  `)).toBe(token);
    expect(bearerToken(token)).toBeNull();
    expect(bearerToken(`Basic ${token}`)).toBeNull();
    expect(bearerToken(`Bearer ${token}x`)).toBeNull();
    expect(bearerToken("Bearer lc_app_short_x")).toBeNull();
    expect(bearerToken(`Bearer oc_live_abcdefgh_${"x".repeat(43)}`)).toBeNull();
    expect(bearerToken(null)).toBeNull();
    expect(parseAppToken(`lc_app_not-a-uuid_${"x".repeat(43)}`)).toBeNull();
    expect(parseAppToken(`mp_app_not-a-uuid_${"x".repeat(43)}`)).toBeNull();
  });
});

describe("API scopes", () => {
  it("keeps known scopes in canonical order and drops the rest", () => {
    expect(normalizeScopes(["bookings:read", "nope", "profile:read", "bookings:read"])).toEqual(["profile:read", "bookings:read"]);
    expect(normalizeScopes(["bookings:create", "bookings:read"])).toEqual(["bookings:read", "bookings:create"]);
    for (const scope of API_SCOPES) expect(SCOPE_LABELS[scope]).toBeTruthy();
  });

  it("grants nothing when none are named", () => {
    for (const asked of [undefined, [], "profile:read", ["nope"]]) expect(normalizeScopes(asked)).toEqual([]);
  });

  it("keeps the seven original labels word for word", () => {
    for (const [scope, label] of Object.entries(LABELS_08)) expect(SCOPE_LABELS[scope as keyof typeof SCOPE_LABELS]).toBe(label);
  });
});
