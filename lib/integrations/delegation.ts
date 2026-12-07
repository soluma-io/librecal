import { createPrivateKey, createSign } from "node:crypto";
import { z } from "zod";
import { DelegationAuthError, IntegrationError, kindForStatus } from "./errors";
import { GOOGLE_CALENDAR_SCOPES } from "./google";
import { REFRESH_MARGIN_MS } from "./oauth";
import type { FetchLike, OAuthCredential } from "./types";

/**
 * Delegation credentials (INT-020, ADR-0021): an admin's Google Workspace service account with
 * domain-wide delegation, or a Microsoft 365 app registration with application permissions, reads
 * and writes the calendars of everyone in an email domain. These are the token sources; the
 * Google and Microsoft calendar adapters then work as with a person's own OAuth tokens.
 */

export { DelegationAuthError };

export type DelegationProvider = "google" | "microsoft";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const MICROSOFT_GRAPH_SCOPE = "https://graph.microsoft.com/.default";
const JWT_LIFETIME_S = 3600;

/** What the UI may show; also cataloged as server text (`integrations.server`). */
export const DELEGATION_ERRORS = {
  googleUnauthorized:
    "Google refused domain-wide delegation. In the Google Admin console, authorize the service account's client ID for the calendar scopes.",
  googleKeyRejected: "Google rejected the service account key. Create a new key and replace it.",
  googleUnknownPerson: "Google Workspace has no user with this address.",
  microsoftRejected: "Microsoft rejected the app. Check the tenant ID, the client ID and the client secret.",
  microsoftForbidden: "Microsoft Graph refused access. Grant the application permission Calendars.ReadWrite and admin consent in Microsoft Entra.",
  microsoftNoMailbox: "Microsoft 365 has no mailbox for this address in the tenant.",
  notAKeyFile: "This is not a Google service account key (JSON).",
} as const;

// ---------------------------------------------------------------------------------- keys (sealed)

/** The sealed part of a Google delegation: only what signing needs, not the whole key file. */
export const googleDelegationKeySchema = z.object({
  clientEmail: z.string().email(),
  privateKey: z.string().min(1),
  privateKeyId: z.string().optional(),
});
export type GoogleDelegationKey = z.infer<typeof googleDelegationKeySchema>;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A tenant GUID or a verified domain such as contoso.onmicrosoft.com; never `common` (app-only needs one tenant). */
export const TENANT_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/i;
export const CLIENT_ID = GUID;

export const microsoftDelegationKeySchema = z.object({
  tenantId: z.string().regex(TENANT_ID),
  clientId: z.string().regex(CLIENT_ID),
  clientSecret: z.string().min(1).max(500),
});
export type MicrosoftDelegationKey = z.infer<typeof microsoftDelegationKeySchema>;

export type DelegationKey = GoogleDelegationKey | MicrosoftDelegationKey;

export const delegationKeySchema = (provider: DelegationProvider) => (provider === "google" ? googleDelegationKeySchema : microsoftDelegationKeySchema);

const keyFileSchema = z.object({
  type: z.literal("service_account"),
  client_email: z.string().email(),
  private_key: z.string().min(1),
  private_key_id: z.string().optional(),
});

/** Reads the JSON key file Google hands out for a service account, keeping only what signing needs. */
export function parseGoogleKeyFile(text: string): { ok: true; key: GoogleDelegationKey } | { ok: false; message: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: DELEGATION_ERRORS.notAKeyFile };
  }
  const parsed = keyFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: DELEGATION_ERRORS.notAKeyFile };
  try {
    if (createPrivateKey(parsed.data.private_key).asymmetricKeyType !== "rsa") return { ok: false, message: DELEGATION_ERRORS.notAKeyFile };
  } catch {
    return { ok: false, message: DELEGATION_ERRORS.notAKeyFile };
  }
  const { client_email: clientEmail, private_key: privateKey, private_key_id: privateKeyId } = parsed.data;
  return { ok: true, key: { clientEmail, privateKey, ...(privateKeyId && { privateKeyId }) } };
}

// ---------------------------------------------------------------------------------- token sources

export type AccessToken = { accessToken: string; expiresAt: number };

const tokenResponse = z.object({ access_token: z.string().min(1), expires_in: z.coerce.number().positive().optional() });
type TokenError = { error?: string; error_description?: string };

async function postForm(fetch: FetchLike, url: string, form: Record<string, string>): Promise<{ res: Response; json: unknown }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form),
  });
  return { res, json: await res.json().catch(() => ({})) };
}

function accessToken(json: unknown, now: number): AccessToken {
  const parsed = tokenResponse.safeParse(json);
  if (!parsed.success) throw new IntegrationError("invalid", "Unexpected token response");
  return { accessToken: parsed.data.access_token, expiresAt: now + (parsed.data.expires_in ?? 3600) * 1000 };
}

/** Server errors and rate limits are retried like any provider's; nothing else is. */
function retryable(status: number): IntegrationError | null {
  const kind = kindForStatus(status);
  return kind === "transient" || kind === "rate_limited" ? new IntegrationError(kind, `Token request failed with HTTP ${status}`, status) : null;
}

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function signedAssertion(key: GoogleDelegationKey, subject: string, now: number): string {
  const iat = Math.floor(now / 1000);
  const header = { alg: "RS256", typ: "JWT", ...(key.privateKeyId && { kid: key.privateKeyId }) };
  const claims = { iss: key.clientEmail, sub: subject, scope: GOOGLE_CALENDAR_SCOPES.join(" "), aud: GOOGLE_TOKEN_URL, iat, exp: iat + JWT_LIFETIME_S };
  const input = `${b64url(header)}.${b64url(claims)}`;
  try {
    return `${input}.${createSign("RSA-SHA256").update(input).sign(key.privateKey).toString("base64url")}`;
  } catch {
    throw new DelegationAuthError("delegation", DELEGATION_ERRORS.googleKeyRejected);
  }
}

function googleTokenError(status: number, body: TokenError): IntegrationError {
  const retry = retryable(status);
  if (retry) return retry;
  // "Invalid email or User ID": the person, not the delegation.
  if (body.error === "invalid_grant" && /e-?mail|user id/i.test(body.error_description ?? "")) {
    return new DelegationAuthError("person", DELEGATION_ERRORS.googleUnknownPerson, status);
  }
  if (body.error === "invalid_grant" || body.error === "invalid_client") return new DelegationAuthError("delegation", DELEGATION_ERRORS.googleKeyRejected, status);
  return new DelegationAuthError("delegation", DELEGATION_ERRORS.googleUnauthorized, status);
}

/**
 * Google domain-wide delegation: a JWT signed with the service account's key, `sub` = the person
 * (RFC 7523 JWT bearer grant). The token then acts as that person, with the calendar scopes only.
 */
export async function googleDelegatedToken(fetch: FetchLike, key: GoogleDelegationKey, subject: string, now: number): Promise<AccessToken> {
  const assertion = signedAssertion(key, subject, now);
  const { res, json } = await postForm(fetch, GOOGLE_TOKEN_URL, { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  if (!res.ok) throw googleTokenError(res.status, json as TokenError);
  return accessToken(json, now);
}

/** Microsoft 365 app-only access: the client credentials grant for Microsoft Graph in the app's tenant. */
export async function microsoftAppToken(fetch: FetchLike, key: MicrosoftDelegationKey, now: number): Promise<AccessToken> {
  const url = `https://login.microsoftonline.com/${encodeURIComponent(key.tenantId)}/oauth2/v2.0/token`;
  const { res, json } = await postForm(fetch, url, {
    grant_type: "client_credentials",
    client_id: key.clientId,
    client_secret: key.clientSecret,
    scope: MICROSOFT_GRAPH_SCOPE,
  });
  if (!res.ok) throw retryable(res.status) ?? new DelegationAuthError("delegation", DELEGATION_ERRORS.microsoftRejected, res.status);
  return accessToken(json, now);
}

// ---------------------------------------------------------------------------------- cache

/**
 * Access tokens in memory until a minute before they expire (they are never stored). Concurrent
 * callers for the same key share one request; failures are not kept. Bounded, oldest out first.
 */
export class DelegatedTokenCache {
  private readonly tokens = new Map<string, AccessToken>();
  private readonly pending = new Map<string, Promise<AccessToken>>();

  constructor(private readonly maxEntries = 5000) {}

  get size(): number {
    return this.tokens.size;
  }

  async get(key: string, now: number, mint: () => Promise<AccessToken>): Promise<AccessToken> {
    const hit = this.tokens.get(key);
    if (hit && hit.expiresAt - REFRESH_MARGIN_MS > now) return hit;
    const running = this.pending.get(key);
    if (running) return running;
    const request = mint()
      .then((token) => {
        this.tokens.delete(key);
        this.tokens.set(key, token);
        while (this.tokens.size > this.maxEntries) this.tokens.delete(this.tokens.keys().next().value as string);
        return token;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, request);
    return request;
  }
}

/**
 * The credential a delegated connection hands the calendar adapter: a token for the person
 * (Google) or the app's token plus the person's mailbox (Microsoft Graph `/users/{mailbox}`).
 * `version` changes when the key is replaced, so a new key never reuses an old token.
 */
export async function delegatedCredential(
  ctx: { fetch: FetchLike; cache: DelegatedTokenCache; now: number },
  delegation: { id: string; provider: DelegationProvider; version: string },
  key: DelegationKey,
  subject: string,
): Promise<OAuthCredential> {
  const person = subject.toLowerCase();
  if (delegation.provider === "google") {
    const google = googleDelegationKeySchema.parse(key);
    const token = await ctx.cache.get(`${delegation.id}:${delegation.version}:${person}`, ctx.now, () => googleDelegatedToken(ctx.fetch, google, person, ctx.now));
    return { accessToken: token.accessToken, expiresAt: token.expiresAt };
  }
  const microsoft = microsoftDelegationKeySchema.parse(key);
  const token = await ctx.cache.get(`${delegation.id}:${delegation.version}`, ctx.now, () => microsoftAppToken(ctx.fetch, microsoft, ctx.now));
  return { accessToken: token.accessToken, expiresAt: token.expiresAt, mailbox: person };
}
