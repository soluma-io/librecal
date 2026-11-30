import type { AuthContext, GenericEndpointContext } from "@better-auth/core";
import { decryptOAuthToken } from "better-auth/oauth2";
import { OIDC_PROVIDER_ID } from "./oidc";

/**
 * Calendars from the sign-in provider (INT-017): the OAuth tokens of an OIDC sign-in go to the
 * person's calendar credential instead of Better Auth's `account` row.
 *
 * The provider may rotate refresh tokens, and presenting a superseded one can revoke the whole
 * grant, so exactly one copy may ever be refreshed: the credential's. Better Auth refreshes
 * through its stored copy when asked (`/refresh-token`, `/get-access-token`, `/account-info`), so
 * these hooks keep it from storing one at all: the tokens are taken out of every write of an OIDC
 * account row and held for the rest of the request, keyed by the request's auth context (the
 * object Better Auth's own `newSession` lives on). After a successful sign-in, the auth hooks
 * hand them over (`takeOidcTokens`); otherwise they are dropped with the request.
 */

/** A sign-in's tokens, in the shape of an OAuth integration credential. */
export type OidcSignInTokens = { accessToken: string; refreshToken?: string; expiresAt: number; scope?: string };

/** What a successful OIDC sign-in hands to the calendar connection. */
export type OidcSignIn = { userId: string; tokens: OidcSignInTokens };

/** Written instead of the tokens: Better Auth's row keeps no access or refresh token. */
const NO_TOKENS = { accessToken: null, refreshToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

/** Same assumption as integration OAuth when a token response omits `expires_in`. */
const DEFAULT_LIFETIME_MS = 3_600_000;

const held = new WeakMap<AuthContext, OidcSignInTokens>();

async function plain(value: unknown, context: AuthContext): Promise<string | undefined> {
  // Stored encrypted (`encryptOAuthTokens`); Better Auth's own helper reads them back.
  return typeof value === "string" && value ? decryptOAuthToken(value, context) : undefined;
}

async function signInTokens(data: Record<string, unknown>, context: AuthContext): Promise<OidcSignInTokens | undefined> {
  const accessToken = await plain(data.accessToken, context);
  if (!accessToken) return undefined;
  const refreshToken = await plain(data.refreshToken, context);
  const expires = data.accessTokenExpiresAt;
  // Better Auth stores scopes comma-separated (only when the account is created).
  const scope = typeof data.scope === "string" && data.scope ? data.scope.split(",").join(" ") : undefined;
  return {
    accessToken,
    ...(refreshToken && { refreshToken }),
    expiresAt: expires instanceof Date ? expires.getTime() : Date.now() + DEFAULT_LIFETIME_MS,
    ...(scope && { scope }),
  };
}

/**
 * Database hook (`account.create.before` / `account.update.before`): for the OIDC provider's
 * account row, holds the tokens for this request and writes none.
 */
export async function withholdOidcTokens(
  data: Record<string, unknown>,
  endpoint: GenericEndpointContext | null,
): Promise<{ data: typeof NO_TOKENS } | undefined> {
  if (data.providerId !== OIDC_PROVIDER_ID) return undefined;
  const tokens = endpoint ? await signInTokens(data, endpoint.context) : undefined;
  if (endpoint && tokens) held.set(endpoint.context, tokens);
  return { data: NO_TOKENS };
}

/** The tokens held during this request, once. */
export function takeOidcTokens(context: AuthContext): OidcSignInTokens | undefined {
  const tokens = held.get(context);
  held.delete(context);
  return tokens;
}
