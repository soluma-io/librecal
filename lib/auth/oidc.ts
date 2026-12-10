/**
 * Single sign-on through one OpenID Connect provider (AUTH-007). Pure helpers shared by the
 * Better Auth setup (lib/auth/auth.ts) and the sign-in pages; no I/O.
 */

/**
 * Better Auth provider id. The provider redirects back to `{origin}/api/auth/callback/oidc`, on the
 * organization's primary origin (ADR-0023), so each host is registered at the provider.
 */
export const OIDC_PROVIDER_ID = "oidc";

/**
 * Zitadel's claim naming the organization (its "resource owner") a person belongs to, sent when
 * the scope below is asked for (ADR-0023). An organization's `required_org_claim` must equal it.
 */
export const ORG_CLAIM = "urn:zitadel:iam:user:resourceowner:id";
export const ORG_CLAIM_SCOPE = "urn:zitadel:iam:user:resourceowner";
/** Zitadel shows its sign-in to members of this organization only (`{prefix}{organization id}`). */
export const ORG_SCOPE_PREFIX = "urn:zitadel:iam:org:id:";

/**
 * Whether the provider's profile (verified ID token claims, or userinfo) belongs to the required
 * organization. No requirement: anyone of the provider. A missing claim never matches.
 */
export function orgClaimMatches(profile: Record<string, unknown>, required: string | null): boolean {
  if (!required) return true;
  const claim = profile[ORG_CLAIM];
  return typeof claim === "string" && claim === required;
}

/** The error a refused organization claim raises in the callback; lib/auth/auth.ts turns it into the sign-in page's notice. */
export const ORG_MISMATCH_CODE = "ORGANIZATION_MISMATCH";

/** Same limit as the name field of the sign-up and profile forms. */
const MAX_NAME_LENGTH = 100;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/**
 * Maps the provider's ID token / userinfo claims to the local user. Only an explicit
 * `email_verified: true` counts as verified (a missing claim does not): account linking and
 * team invitations rely on it. `sub` and `email` are read by Better Auth itself.
 */
export function oidcProfileToUser(profile: Record<string, unknown>): { name: string; emailVerified: boolean } {
  const name = text(profile.name) ?? text(profile.preferred_username) ?? text(profile.email)?.split("@")[0] ?? "";
  return {
    name: name.slice(0, MAX_NAME_LENGTH),
    emailVerified: profile.email_verified === true || profile.email_verified === "true",
  };
}

type EndpointContext = { path?: string; params?: unknown; body?: unknown } | null | undefined;

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;

/** True inside the provider's OAuth callback, the only place an OIDC sign-in creates a user. */
export function isOidcCallback(ctx: EndpointContext): boolean {
  return ctx?.path === "/callback/:id" && field(ctx.params, "id") === OIDC_PROVIDER_ID;
}

/**
 * Better Auth endpoints that sign someone in, or set a password, without the OIDC provider.
 * `ctx.path` is the endpoint's route pattern.
 */
const PASSWORD_AND_LINK_PATHS = new Set([
  "/sign-in/email",
  "/sign-up/email",
  "/sign-in/magic-link",
  "/magic-link/verify",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  // SAML providers from the admin UI (ADR-0020): OIDC_ONLY means the env provider is the only one.
  "/sign-in/sso",
  "/sso/saml2/sp/acs/:providerId",
]);

/** Endpoints whose body or route names an OAuth provider. */
const providerOf = (ctx: NonNullable<EndpointContext>): unknown => {
  if (ctx.path === "/sign-in/social" || ctx.path === "/link-social") return field(ctx.body, "provider");
  if (ctx.path === "/callback/:id") return field(ctx.params, "id");
  return undefined;
};

/** OIDC_ONLY: whether a request must be refused because it doesn't go through the provider. */
export function refusedWhenOidcOnly(ctx: EndpointContext): boolean {
  if (!ctx?.path) return false;
  if (PASSWORD_AND_LINK_PATHS.has(ctx.path)) return true;
  const provider = providerOf(ctx);
  return provider !== undefined && provider !== OIDC_PROVIDER_ID;
}

/**
 * A client-submitted ID token (`/sign-in/social` with `idToken`) skips the authorization-code
 * flow, its state, PKCE and nonce checks. The sign-in pages never send one, so the provider
 * only accepts ID tokens from its own code exchange.
 */
export function isOidcIdTokenSignIn(ctx: EndpointContext): boolean {
  return ctx?.path === "/sign-in/social" && field(ctx.body, "provider") === OIDC_PROVIDER_ID && field(ctx.body, "idToken") !== undefined;
}
