import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeCaldav } from "@/tests/integration/fakes/caldav";
import type { Env } from "@/lib/env";
import { caldavCalendar } from "./caldav";
import { IntegrationError } from "./errors";
import { clearOidcDiscoveryCache, discoverTokenEndpoint, oidcCaldav, oidcCaldavCalendar } from "./oidc-caldav";
import { providerDisplayName, resolveTokenEndpoint } from "./registry";
import type { FetchLike, OAuthCredential } from "./types";

const ORIGIN = "https://mail.example.test";
const BASIC = `Basic ${Buffer.from("ada:app-password").toString("base64")}`;
const calendars = [
  { slug: "default", name: "Calendar", color: "#3366ff" },
  { slug: "work", name: "Work" },
];

const env = (over: Partial<NonNullable<Env["oidc"]>> = {}) =>
  ({
    oidc: { issuer: "https://id.example.test", clientId: "cid", clientSecret: "secret", name: "Acme ID", scopes: ["openid"], caldavUrl: `${ORIGIN}/dav/cal/`, ...over },
  }) as Env;

const token: OAuthCredential = { accessToken: "access-1", refreshToken: "refresh-1", expiresAt: Date.now() + 3_600_000 };
const range = { start: Date.parse("2026-10-05T00:00:00Z"), end: Date.parse("2026-10-06T00:00:00Z"), timeZone: "UTC" };

describe("CalDAV adapter: Basic and Bearer (INT-004, INT-017)", () => {
  it("logs in with Basic for password connections", async () => {
    const dav = createFakeCaldav({ origin: ORIGIN, user: "ada", calendars, authorize: (a) => a === BASIC });
    const listed = await caldavCalendar.listCalendars({
      credential: { serverUrl: `${ORIGIN}/dav/cal/`, username: "ada", password: "app-password" },
      fetch: dav.fetch,
      saveCredential: async () => undefined,
    });
    expect(listed.map((c) => c.name)).toEqual(["Calendar", "Work"]);
    expect(new Set(dav.requests.map((r) => r.authorization))).toEqual(new Set([BASIC]));
  });

  it("sends the access token as a bearer token to the configured server", async () => {
    const dav = createFakeCaldav({ origin: ORIGIN, user: "ada", calendars, authorize: (a) => a === "Bearer access-1" });
    const ctx = { credential: token, fetch: dav.fetch, saveCredential: async () => undefined, env: env() };
    expect(await oidcCaldavCalendar.listCalendars(ctx)).toEqual([
      { externalId: dav.calendarUrl("default"), name: "Calendar", color: "#3366ff", readOnly: false },
      { externalId: dav.calendarUrl("work"), name: "Work", color: undefined, readOnly: false },
    ]);
    const created = await oidcCaldavCalendar.createEvent!(ctx, dav.calendarUrl("work"), {
      uid: "booking-1",
      title: "Intro",
      description: "",
      start: range.start + 36_000_000,
      end: range.start + 37_800_000,
      timeZone: "UTC",
      organizer: { name: "Ada", email: "ada@example.test" },
      attendees: [{ name: "Grace", email: "grace@example.test" }],
    });
    expect(created.externalId).toBe(`${dav.calendarUrl("work")}booking-1.ics`);
    const busy = await oidcCaldavCalendar.getBusy(ctx, [dav.calendarUrl("work")], range);
    expect(busy[dav.calendarUrl("work")]).toEqual([{ start: range.start + 36_000_000, end: range.start + 37_800_000, externalEventId: "booking-1" }]);
    expect(new Set(dav.requests.map((r) => r.authorization))).toEqual(new Set(["Bearer access-1"]));
  });

  it("maps a rejected token to an auth error (INT-012)", async () => {
    const dav = createFakeCaldav({ origin: ORIGIN, user: "ada", calendars, authorize: () => false });
    const ctx = { credential: token, fetch: dav.fetch, saveCredential: async () => undefined, env: env() };
    await expect(oidcCaldavCalendar.listCalendars(ctx)).rejects.toMatchObject({ kind: "auth" });
  });

  it("never sends the token to another origin", async () => {
    const dav = createFakeCaldav({ origin: ORIGIN, user: "ada", calendars, authorize: (a) => a === "Bearer access-1" });
    const ctx = { credential: token, fetch: dav.fetch, saveCredential: async () => undefined, env: env() };
    await expect(oidcCaldavCalendar.getBusy(ctx, ["https://elsewhere.example.test/cal/"], range)).rejects.toMatchObject({ kind: "invalid" });
    expect(dav.requests.some((r) => r.url.startsWith("https://elsewhere.example.test"))).toBe(false);
  });

  it("is unusable once the instance no longer configures it", async () => {
    const dav = createFakeCaldav({ origin: ORIGIN, user: "ada", calendars, authorize: () => true });
    const ctx = { credential: token, fetch: dav.fetch, saveCredential: async () => undefined, env: env({ caldavUrl: undefined }) };
    await expect(oidcCaldavCalendar.listCalendars(ctx)).rejects.toMatchObject({ kind: "auth" });
    expect(dav.requests).toEqual([]);
  });
});

describe("token endpoint from OIDC discovery (INT-017)", () => {
  beforeEach(() => clearOidcDiscoveryCache());

  const discovery = (doc: unknown, status = 200) =>
    vi.fn<FetchLike>(async () => new Response(JSON.stringify(doc), { status, headers: { "content-type": "application/json" } }));

  it("reads the token endpoint once per issuer, with a timeout", async () => {
    const fetch = discovery({ issuer: "https://id.example.test/", token_endpoint: "https://id.example.test/auth/token" });
    expect(await discoverTokenEndpoint(env(), fetch)).toEqual({ tokenUrl: "https://id.example.test/auth/token", clientAuth: "body" });
    expect(await resolveTokenEndpoint(oidcCaldav as never, env(), fetch)).toEqual({ tokenUrl: "https://id.example.test/auth/token", clientAuth: "body" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://id.example.test/.well-known/openid-configuration");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses another issuer's document and a plain-http token endpoint", async () => {
    await expect(discoverTokenEndpoint(env(), discovery({ issuer: "https://other.example.test", token_endpoint: "https://other.example.test/token" }))).rejects.toMatchObject({
      kind: "invalid",
    });
    await expect(discoverTokenEndpoint(env(), discovery({ issuer: "https://id.example.test", token_endpoint: "http://id.example.test/token" }))).rejects.toMatchObject({
      kind: "invalid",
    });
  });

  it("treats an unreachable or failing provider as transient, never as revoked tokens, and doesn't cache failures", async () => {
    await expect(discoverTokenEndpoint(env(), discovery({}, 503))).rejects.toMatchObject({ kind: "transient" });
    await expect(discoverTokenEndpoint(env(), discovery({}, 403))).rejects.toMatchObject({ kind: "invalid" });
    const ok = discovery({ issuer: "https://id.example.test", token_endpoint: "https://id.example.test/token" });
    expect((await discoverTokenEndpoint(env(), ok)).tokenUrl).toBe("https://id.example.test/token");
  });

  it("is an auth error when single sign-on is gone", async () => {
    await expect(discoverTokenEndpoint({ oidc: null }, discovery({}))).rejects.toBeInstanceOf(IntegrationError);
  });
});

describe("the provider definition (INT-017)", () => {
  it("is named after the sign-in provider and configured only with OIDC_CALDAV_URL", () => {
    expect(providerDisplayName(oidcCaldav as never, env())).toBe("Acme ID calendar");
    expect(oidcCaldav.viaSignIn).toBe(true);
    expect(oidcCaldav.client?.(env())).toEqual({ clientId: "cid", clientSecret: "secret" });
    expect(oidcCaldav.client?.(env({ caldavUrl: undefined }))).toBeNull();
  });
});
