# ADR-0008: Single sign-on through one OIDC provider (Better Auth generic OAuth)

Instance-wide single sign-on with one OpenID Connect provider, configured by environment
variables, built on Better Auth's `genericOAuth` plugin.

Last updated: 2026-11-29

- **Status:** Proposed
- **Date:** 2026-11-29
- **Related:** [ADR-0004](./0004-auth-better-auth.md), [../03-architecture/self-hosting.md](../03-architecture/self-hosting.md#single-sign-on-oidc), [../03-architecture/security.md](../03-architecture/security.md), AUTH-007

## Context

Self-hosters often run an identity provider already (Keycloak, Authentik, Zitadel, a mail
server's identity service) and want OpenCalendar to sign people in through it, sometimes as the
only way in. ADR-0004 planned SSO through the `@better-auth/sso` plugin, which keeps many
providers in an `ssoProvider` table, picks one by email domain and needs an admin UI and a
migration. A single provider per instance covers the common self-hosted case.

Better Auth 1.7's `genericOAuth` plugin (read in `node_modules/better-auth/dist/plugins/generic-oauth`)
registers a provider as a regular social provider: `signIn.social` starts it, the core
`/callback/:id` endpoint finishes it, and with a `discoveryUrl` it verifies ID tokens against the
provider's JWKS, issuer and audience and binds them with a nonce. PKCE is on by default.

## Decision

We add one OIDC provider, id `oidc`, through `genericOAuth`, configured only by runtime variables
(`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME`, `OIDC_SCOPES`,
`OIDC_ONLY`), like the Google and Microsoft providers (ADR-0003: no rebuilds for configuration).

- `requireIdTokenVerification` and PKCE are on; ID tokens posted directly to `/sign-in/social`
  are refused for this provider, so every sign-in goes through the code flow.
- The provider decides who exists: `decideSignup` takes a `singleSignOn` input that bypasses the
  sign-up mode (first-run admin and disabled accounts unchanged).
- Account linking stays Better Auth's verified-email rule with no trusted providers (a trusted
  provider would link without `email_verified`).
- `OIDC_ONLY` refuses password, email-link and other-provider endpoints in `hooks.before`, and
  turns off sign-in after email verification.
- Signing out ends the local session only (`disableProviderLogout`).

## Consequences

### Positive

- No schema change, no admin UI, no new dependency; the provider works like the existing social
  providers, including encrypted token storage and the sign-in error page.
- One code path for every standards-compliant provider.

### Negative

- One provider per instance; no mapping of email domains to teams or providers (both parts of
  AUTH-007) and no SAML. These still need the SSO plugin or an extension later.
- Changing the provider needs a restart.
- Linking relies on the provider's `email_verified` claim being truthful.

### Follow-ups

- SAML and per-domain providers (rest of AUTH-007) when needed, likely through `@better-auth/sso`.

## Alternatives considered

| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| `@better-auth/sso` plugin (ADR-0004 plan) | Many providers, domain routing, SAML | Table, migration, admin UI; more than one provider is rarely needed self-hosted | Larger change for the common case |
| Hand-written OIDC client | Full control | Token and key handling are easy to get wrong | Better Auth already does it |
| Proxy-level auth (oauth2-proxy, forward auth) | No app change | Can't create accounts or link them; public booking pages must stay open | Doesn't fit per-user accounts |

## References

- OpenID Connect Core 1.0 and Discovery 1.0; RFC 7636 (PKCE).
- Better Auth generic OAuth plugin, version in `package-lock.json`.
