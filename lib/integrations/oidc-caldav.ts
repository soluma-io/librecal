import { z } from "zod";
import type { Env } from "@/lib/env";
import { TtlCache } from "@/lib/ttl-cache";
import { davCalendar } from "./caldav";
import { IntegrationError } from "./errors";
import { oauthCredentialSchema } from "./oauth";
import type { FetchLike, OAuthCredential, ProviderDefinition, TokenEndpoint } from "./types";

/**
 * Calendars from the sign-in provider (INT-017): the OpenID Connect provider's own CalDAV server
 * (OIDC_CALDAV_URL), reached with the OAuth tokens of a sign-in instead of a password. The tokens
 * arrive with each OIDC sign-in (features/calendars/server/sign-in.ts), are refreshed at the token
 * endpoint from the provider's discovery document with the sign-in client (OIDC_CLIENT_ID and
 * OIDC_CLIENT_SECRET), and the calendars are read and written by the generic CalDAV adapter with
 * `Authorization: Bearer`.
 */

export const OIDC_CALDAV_PROVIDER_ID = "oidc_caldav";

const DISCOVERY_TIMEOUT_MS = 5_000;

const discoveryDocument = z.object({ issuer: z.string(), token_endpoint: z.string().url() });

const trimSlash = (value: string) => value.replace(/\/+$/, "");

/** Discovery documents, per issuer, for an hour; failures are not cached (TtlCache). */
const discoveries = new TtlCache<TokenEndpoint>(60 * 60_000, 10);

/** Test helper: forget cached discovery documents. */
export function clearOidcDiscoveryCache(): void {
  discoveries.clear();
}

async function loadTokenEndpoint(issuer: string, fetch: FetchLike): Promise<TokenEndpoint> {
  const res = await fetch(`${issuer}/.well-known/openid-configuration`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
  });
  // Never "auth": a provider that is down or misconfigured doesn't make people's tokens invalid.
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new IntegrationError(res.status >= 500 || res.status === 429 ? "transient" : "invalid", `OIDC discovery failed with HTTP ${res.status}`, res.status);
  }
  const parsed = discoveryDocument.safeParse(await res.json().catch(() => null));
  // The document must be the configured issuer's (OpenID Connect Discovery 1.0, section 4.3), and
  // an https issuer must not send the client secret and refresh tokens over plain http.
  if (!parsed.success || trimSlash(parsed.data.issuer) !== issuer) throw new IntegrationError("invalid", "OIDC discovery document doesn't match the issuer");
  const tokenUrl = parsed.data.token_endpoint;
  if (issuer.startsWith("https:") && !tokenUrl.startsWith("https:")) throw new IntegrationError("invalid", "OIDC token endpoint isn't https");
  // Same client authentication as Better Auth's code exchange at sign-in (client_secret_post).
  return { tokenUrl, clientAuth: "body" };
}

/** The token endpoint from the issuer's discovery document, cached for an hour, 5 s timeout. */
export function discoverTokenEndpoint(env: Pick<Env, "oidc">, fetch: FetchLike): Promise<TokenEndpoint> {
  const issuer = env.oidc?.issuer;
  if (!issuer) return Promise.reject(new IntegrationError("auth", "Single sign-on is no longer configured on this instance"));
  return discoveries.get(issuer, () => loadTokenEndpoint(issuer, fetch));
}

/**
 * The generic CalDAV adapter with the access token as a bearer token. The server is the
 * operator's (OIDC_CALDAV_URL), not user input, so requests go through the plain provider fetch
 * (`defaultFetchFor`: oauth2 providers), not the SSRF-safe one for user-supplied URLs; it may be
 * on a private network. Requests stay on that server's origin, so the token never goes elsewhere.
 */
export const oidcCaldavCalendar = davCalendar<OAuthCredential>((ctx) => {
  const serverUrl = ctx.env?.oidc?.caldavUrl;
  if (!serverUrl) throw new IntegrationError("auth", "Calendars from single sign-on are no longer configured on this instance");
  return { serverUrl, auth: { type: "bearer", token: ctx.credential.accessToken }, sameOriginOnly: true };
});

export const oidcCaldav: ProviderDefinition<OAuthCredential> = {
  id: OIDC_CALDAV_PROVIDER_ID,
  name: "Single sign-on calendar",
  displayName: (env) => `${env.oidc?.name ?? "Single sign-on"} calendar`,
  auth: "oauth2",
  viaSignIn: true,
  // The sign-in client refreshes the tokens; the feature is on only with OIDC_CALDAV_URL.
  client: (env) => (env.oidc?.caldavUrl ? { clientId: env.oidc.clientId, clientSecret: env.oidc.clientSecret } : null),
  tokenEndpoint: discoverTokenEndpoint,
  configureHint: "Set OIDC_CALDAV_URL (with the OIDC_* sign-in variables) to connect people's calendars when they sign in.",
  credentialSchema: oauthCredentialSchema,
  calendar: oidcCaldavCalendar,
};
