import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DelegatedTokenCache,
  DelegationAuthError,
  GOOGLE_TOKEN_URL,
  delegatedCredential,
  googleDelegatedToken,
  microsoftAppToken,
  parseGoogleKeyFile,
  type GoogleDelegationKey,
  type MicrosoftDelegationKey,
} from "./delegation";
import { IntegrationError } from "./errors";
import { GOOGLE_CALENDAR_SCOPES } from "./google";
import { microsoftCalendar } from "./microsoft";
import type { FetchLike } from "./types";

/** Delegation credentials (INT-020): token sources for Google domain-wide delegation and Microsoft app-only access. */

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const NOW = Date.parse("2026-10-01T08:00:00Z");

const googleKey: GoogleDelegationKey = { clientEmail: "meetpad@project.iam.gserviceaccount.com", privateKey: PEM, privateKeyId: "kid-1" };
const msKey: MicrosoftDelegationKey = { tenantId: "11111111-2222-3333-4444-555555555555", clientId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", clientSecret: "s3cret" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function recorder(respond: (url: URL, body: URLSearchParams) => Response) {
  const calls: { url: URL; method: string; headers: Headers; body: URLSearchParams }[] = [];
  const fetch: FetchLike = async (raw, init = {}) => {
    const url = new URL(raw);
    const body = new URLSearchParams(init.body instanceof URLSearchParams ? init.body : String(init.body ?? ""));
    calls.push({ url, method: (init.method ?? "GET").toUpperCase(), headers: new Headers(init.headers), body });
    return respond(url, body);
  };
  return { fetch, calls };
}

const b64json = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;

describe("Google service account key file", () => {
  const file = { type: "service_account", project_id: "p", private_key_id: "kid-1", private_key: PEM, client_email: googleKey.clientEmail, client_id: "123" };

  it("keeps only the email, the key and its id", () => {
    expect(parseGoogleKeyFile(JSON.stringify(file))).toEqual({ ok: true, key: googleKey });
  });

  it("refuses text that is not a service account key", () => {
    expect(parseGoogleKeyFile("not json")).toMatchObject({ ok: false });
    expect(parseGoogleKeyFile(JSON.stringify({ ...file, type: "authorized_user" }))).toMatchObject({ ok: false });
    expect(parseGoogleKeyFile(JSON.stringify({ ...file, private_key: "-----BEGIN PRIVATE KEY-----\nnope\n-----END PRIVATE KEY-----\n" }))).toMatchObject({ ok: false });
    expect(parseGoogleKeyFile(JSON.stringify({ ...file, client_email: "nope" }))).toMatchObject({ ok: false });
  });
});

describe("Google domain-wide delegation token (RFC 7523 JWT bearer grant)", () => {
  it("signs a JWT for the person with the calendar scopes and exchanges it", async () => {
    const api = recorder(() => json({ access_token: "ya29.delegated", expires_in: 3599, token_type: "Bearer" }));
    const token = await googleDelegatedToken(api.fetch, googleKey, "ada@example.com", NOW);
    expect(token).toEqual({ accessToken: "ya29.delegated", expiresAt: NOW + 3_599_000 });

    const [call] = api.calls;
    expect(call.method).toBe("POST");
    expect(call.url.toString()).toBe(GOOGLE_TOKEN_URL);
    expect(call.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(call.body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    const assertion = call.body.get("assertion")!;
    const [header, claims, signature] = assertion.split(".");
    expect(b64json(header)).toEqual({ alg: "RS256", typ: "JWT", kid: "kid-1" });
    expect(b64json(claims)).toEqual({
      iss: googleKey.clientEmail,
      sub: "ada@example.com",
      scope: GOOGLE_CALENDAR_SCOPES.join(" "),
      aud: GOOGLE_TOKEN_URL,
      iat: NOW / 1000,
      exp: NOW / 1000 + 3600,
    });
    const verify = createVerify("RSA-SHA256");
    verify.update(`${header}.${claims}`);
    expect(verify.verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("asks only for the calendar scopes the Google adapter uses", () => {
    expect(GOOGLE_CALENDAR_SCOPES).toEqual(["https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/calendar.events"]);
  });

  it("blames the delegation when the client is not authorized for the scopes", async () => {
    const api = recorder(() => json({ error: "unauthorized_client", error_description: "Client is unauthorized to retrieve access tokens using this method" }, 401));
    const error = await googleDelegatedToken(api.fetch, googleKey, "ada@example.com", NOW).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DelegationAuthError);
    expect(error).toMatchObject({ kind: "auth", target: "delegation" });
  });

  it("blames the person when Google does not know the address", async () => {
    const api = recorder(() => json({ error: "invalid_grant", error_description: "Invalid email or User ID" }, 400));
    const error = await googleDelegatedToken(api.fetch, googleKey, "ghost@example.com", NOW).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: "auth", target: "person" });
  });

  it("blames the delegation for a rejected key, and retries server errors", async () => {
    const bad = recorder(() => json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, 400));
    expect(await googleDelegatedToken(bad.fetch, googleKey, "ada@example.com", NOW).catch((e: unknown) => e)).toMatchObject({ kind: "auth", target: "delegation" });
    const gone = recorder(() => json({ error: "invalid_client", error_description: "The OAuth client was not found." }, 401));
    expect(await googleDelegatedToken(gone.fetch, googleKey, "ada@example.com", NOW).catch((e: unknown) => e)).toMatchObject({ kind: "auth", target: "delegation" });
    const down = recorder(() => json({}, 503));
    const error = await googleDelegatedToken(down.fetch, googleKey, "ada@example.com", NOW).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IntegrationError);
    expect(error).not.toBeInstanceOf(DelegationAuthError);
    expect(error).toMatchObject({ kind: "transient" });
  });
});

describe("Microsoft app-only token (client credentials grant)", () => {
  it("requests a Graph token for the tenant with the app's id and secret", async () => {
    const api = recorder(() => json({ access_token: "eyJ.app", expires_in: 3599, token_type: "Bearer" }));
    expect(await microsoftAppToken(api.fetch, msKey, NOW)).toEqual({ accessToken: "eyJ.app", expiresAt: NOW + 3_599_000 });
    const [call] = api.calls;
    expect(call.method).toBe("POST");
    expect(call.url.toString()).toBe(`https://login.microsoftonline.com/${msKey.tenantId}/oauth2/v2.0/token`);
    expect(Object.fromEntries(call.body)).toEqual({
      grant_type: "client_credentials",
      client_id: msKey.clientId,
      client_secret: msKey.clientSecret,
      scope: "https://graph.microsoft.com/.default",
    });
  });

  it("blames the delegation for a wrong secret, app or tenant", async () => {
    for (const [error, status] of [["invalid_client", 401], ["unauthorized_client", 400], ["invalid_request", 400]] as const) {
      const api = recorder(() => json({ error, error_description: "AADSTS7000215: Invalid client secret provided." }, status));
      expect(await microsoftAppToken(api.fetch, msKey, NOW).catch((e: unknown) => e)).toMatchObject({ kind: "auth", target: "delegation" });
    }
  });
});

describe("delegated token cache", () => {
  it("reuses a token until shortly before it expires, and mints once for concurrent callers", async () => {
    const cache = new DelegatedTokenCache();
    let minted = 0;
    const mint = async () => {
      minted += 1;
      await new Promise((r) => setTimeout(r, 5));
      return { accessToken: `t${minted}`, expiresAt: NOW + 3_600_000 };
    };
    const [a, b] = await Promise.all([cache.get("k", NOW, mint), cache.get("k", NOW, mint)]);
    expect([a.accessToken, b.accessToken, minted]).toEqual(["t1", "t1", 1]);
    expect((await cache.get("k", NOW + 3_000_000, mint)).accessToken).toBe("t1");
    // Within a minute of expiry: a new one.
    expect((await cache.get("k", NOW + 3_550_000, mint)).accessToken).toBe("t2");
    expect((await cache.get("other", NOW, mint)).accessToken).toBe("t3");
  });

  it("does not keep failures", async () => {
    const cache = new DelegatedTokenCache();
    await expect(cache.get("k", NOW, async () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect((await cache.get("k", NOW, async () => ({ accessToken: "ok", expiresAt: NOW + 3_600_000 }))).accessToken).toBe("ok");
  });

  it("stays bounded", async () => {
    const cache = new DelegatedTokenCache(3);
    for (const k of ["a", "b", "c", "d"]) await cache.get(k, NOW, async () => ({ accessToken: k, expiresAt: NOW + 3_600_000 }));
    expect(cache.size).toBe(3);
  });
});

describe("delegatedCredential", () => {
  it("Google: one token per person, carrying no mailbox (the token is the person's)", async () => {
    const api = recorder((_url, body) => json({ access_token: `g-${b64json(body.get("assertion")!.split(".")[1]).sub}`, expires_in: 3600 }));
    const cache = new DelegatedTokenCache();
    const delegation = { id: "d1", provider: "google" as const, version: "v1" };
    const ada = await delegatedCredential({ fetch: api.fetch, cache, now: NOW }, delegation, googleKey, "ada@example.com");
    const bob = await delegatedCredential({ fetch: api.fetch, cache, now: NOW }, delegation, googleKey, "bob@example.com");
    await delegatedCredential({ fetch: api.fetch, cache, now: NOW }, delegation, googleKey, "ada@example.com");
    expect(ada).toEqual({ accessToken: "g-ada@example.com", expiresAt: NOW + 3_600_000 });
    expect(bob.accessToken).toBe("g-bob@example.com");
    expect(api.calls).toHaveLength(2);
  });

  it("Microsoft: one app token for the tenant, the person as the mailbox", async () => {
    const api = recorder(() => json({ access_token: "app", expires_in: 3600 }));
    const cache = new DelegatedTokenCache();
    const delegation = { id: "d2", provider: "microsoft" as const, version: "v1" };
    const ada = await delegatedCredential({ fetch: api.fetch, cache, now: NOW }, delegation, msKey, "ada@example.com");
    const bob = await delegatedCredential({ fetch: api.fetch, cache, now: NOW }, delegation, msKey, "bob@example.com");
    expect(ada).toEqual({ accessToken: "app", expiresAt: NOW + 3_600_000, mailbox: "ada@example.com" });
    expect(bob.mailbox).toBe("bob@example.com");
    expect(api.calls).toHaveLength(1);
    // A replaced key (new version) gets a new token.
    await delegatedCredential({ fetch: api.fetch, cache, now: NOW }, { ...delegation, version: "v2" }, msKey, "ada@example.com");
    expect(api.calls).toHaveLength(2);
  });
});

describe("Microsoft Graph adapter with an app-only token", () => {
  const GRAPH = "https://graph.microsoft.com/v1.0";
  const cred = { accessToken: "app", expiresAt: NOW + 3_600_000, mailbox: "ada@example.com" };
  const graph = (respond: (url: URL) => Response) => {
    const calls: { url: URL; method: string; headers: Headers }[] = [];
    const fetch: FetchLike = async (raw, init = {}) => {
      const url = new URL(raw);
      calls.push({ url, method: (init.method ?? "GET").toUpperCase(), headers: new Headers(init.headers) });
      return respond(url);
    };
    return { calls, ctx: { credential: cred, fetch, saveCredential: async () => undefined } };
  };

  it("reads /users/{email}/… instead of /me/…", async () => {
    const api = graph((url) =>
      url.pathname.endsWith("/calendars")
        ? json({ value: [{ id: "c1", name: "Calendar", canEdit: true, isDefaultCalendar: true }] })
        : url.pathname.endsWith("/calendarView")
          ? json({ value: [{ id: "e1", showAs: "busy", start: { dateTime: "2026-10-05T10:00:00" }, end: { dateTime: "2026-10-05T11:00:00" } }] })
          : json({ id: "new", onlineMeeting: null }),
    );
    expect(await microsoftCalendar.listCalendars(api.ctx)).toEqual([{ externalId: "c1", name: "Calendar", color: undefined, readOnly: false, primary: true }]);
    await microsoftCalendar.getBusy(api.ctx, ["c1"], { start: Date.parse("2026-10-05T00:00:00Z"), end: Date.parse("2026-10-06T00:00:00Z"), timeZone: "UTC" });
    const event = { uid: "u1", title: "Intro", description: "", start: NOW, end: NOW + 1_800_000, timeZone: "UTC", organizer: { name: "Ada", email: "ada@example.com" }, attendees: [] };
    await microsoftCalendar.createEvent!(api.ctx, "c1", event);
    await microsoftCalendar.updateEvent!(api.ctx, "c1", "new", event);
    await microsoftCalendar.deleteEvent!(api.ctx, "c1", "new");
    const user = `/v1.0/users/${encodeURIComponent("ada@example.com")}`;
    expect(api.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      `GET ${user}/calendars`,
      `GET ${user}/calendars/c1/calendarView`,
      `POST ${user}/calendars/c1/events`,
      `PATCH ${user}/events/new`,
      `DELETE ${user}/events/new`,
    ]);
    expect(api.calls.every((c) => c.headers.get("authorization") === "Bearer app")).toBe(true);
    expect(api.calls[0].url.origin + api.calls[0].url.pathname).toBe(`${GRAPH}/users/ada%40example.com/calendars`);
  });

  it("says the person has no mailbox in the tenant when Graph does not find them", async () => {
    const api = graph(() => json({ error: { code: "ErrorInvalidUser" } }, 404));
    expect(await microsoftCalendar.listCalendars(api.ctx).catch((e: unknown) => e)).toMatchObject({ kind: "auth", target: "person" });
  });
});
