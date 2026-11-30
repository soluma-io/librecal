# ADR-0009: Calendars from the sign-in provider, with the sign-in's OAuth tokens

When the OIDC sign-in provider also serves people's calendars over CalDAV, each sign-in connects
those calendars with its own OAuth tokens; the calendar credential becomes the only holder of the
refresh token.

Last updated: 2026-11-30

- **Status:** Proposed
- **Date:** 2026-11-30
- **Related:** [ADR-0004](./0004-auth-better-auth.md), [ADR-0006](./0006-caldav-first-calendar-strategy.md), [ADR-0008](./0008-single-sign-on-generic-oidc.md), [../03-architecture/integrations.md](../03-architecture/integrations.md#calendars-from-the-sign-in-provider-int-017), [../03-architecture/self-hosting.md](../03-architecture/self-hosting.md#calendars-from-the-sign-in-provider), INT-017

## Context

Some identity providers are also the groupware server: a mail server such as Stalwart is its own
OpenID Connect provider and serves CalDAV, and accepts its OAuth access tokens as
`Authorization: Bearer` on CalDAV when the token carries its calendar scope. People who sign in
through it (ADR-0008) should not have to create an app password and paste it into a CalDAV
form to get their calendars connected.

ADR-0004 keeps calendar OAuth separate from login OAuth, and the existing OAuth calendar
providers (Google, Microsoft) run their own consent flow. A separate flow against the same
provider would mean registering a second redirect URI and a second consent for the same
person and server.

Facts that shaped the decision (Better Auth 1.7, read in `node_modules/better-auth/dist`):

- The OAuth callback writes the sign-in's tokens (encrypted) to the `account` row on every
  sign-in, and exposes `/refresh-token`, `/get-access-token` and `/account-info`, which refresh
  through that stored refresh token for the signed-in user.
- Database hooks (`account.create.before` / `update.before`) run inside the callback request,
  with the request's endpoint context, and may change what is written. `hooks.after` sees the
  same per-request auth context, where `newSession` marks a completed sign-in.
- Stalwart (its OAuth documentation) rotates refresh tokens on every refresh and, when a
  superseded refresh token is presented, deletes the whole grant. Two holders of one refresh
  token would revoke each other.

## Decision

We add a calendar provider `oidc_caldav` that takes its tokens from the OIDC sign-in instead of a
connect flow, configured by one variable, `OIDC_CALDAV_URL` (with `offline_access` required in
`OIDC_SCOPES`).

- **Hand-over at sign-in.** The account hooks take the tokens out of every write of the OIDC
  `account` row and hold them for the request; after a successful sign-in the auth layer hands
  them to the calendar layer, which runs after the response (Next `after()`) and never fails the
  sign-in. The calendar layer uses the normal `connectAccount` path (same defaults), with one
  addition: an existing connection gets the new tokens before the calendars are listed, because
  they are the newest of a rotating pair.
- **One holder.** Better Auth's row stores no access or refresh token for this provider while
  the feature is on, so nothing can refresh through Better Auth. The credential refreshes
  through the existing `refreshIfNeeded` path (advisory lock), at the token endpoint from the
  provider's discovery document, with the sign-in client.
- **Reuse the CalDAV adapter.** The adapter is parametrized by how the account is reached
  (Basic or Bearer); the bearer variant pins requests to the configured server's origin.
- **People stay in control.** Removing the connection is remembered
  (`profile_settings.calendar_from_sign_in`) and later sign-ins leave it alone until the person
  turns it on again, which sends them through sign-in.

## Consequences

### Positive

- People who sign in through the provider get their calendars without app passwords; a
  password never reaches OpenCalendar.
- No second OAuth client, redirect URI or consent; works with any provider that accepts its
  access tokens on CalDAV.
- Rotating refresh tokens are handled safely; a revoked grant shows up through the existing
  INT-012 path, and signing in again repairs it.

### Negative

- Calendar access depends on the sign-in scopes: every sign-in requests them, and a provider
  that shows consent will show it for calendar access too.
- With the feature on, Better Auth's `/get-access-token` and `/account-info` can't serve the
  OIDC account (they are not used by OpenCalendar).
- A sign-in only connects calendars when the provider issues a refresh token and the CalDAV
  server accepts its access tokens; neither can be checked at startup.
- Someone who already connected the same server with a password sees the calendars twice until
  they remove one connection (no automatic merging).

### Follow-ups

- Optionally revoke the replaced refresh token at the provider's revocation endpoint once it is
  known whether the provider ties sign-ins to one grant.
- Offer merging a password CalDAV connection to the same server into the sign-in one
  (re-pointing booking references).

## Alternatives considered

| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Separate calendar OAuth flow against the same provider (like Google) | Matches ADR-0004's separation | Second redirect URI and consent; the provider sees two clients | More setup for operators and people for the same result |
| Read tokens from Better Auth's `account` row when needed | No hooks | Two code paths could refresh one rotating token; Better Auth endpoints would revoke the credential's grant | Unsafe with rotation |
| Copy tokens after sign-in and clear the row then | Uses only `hooks.after` | The row holds a refresh token until the copy succeeds; a failed copy leaves it there | Never storing it is simpler to reason about |
| Store the server URL in the credential | Like password CalDAV | A changed `OIDC_CALDAV_URL` would need re-sign-ins to take effect | The operator's URL belongs to the env |

## References

- RFC 6749 (refresh tokens), RFC 6750 (Bearer), OpenID Connect Discovery 1.0, RFC 4791 (CalDAV).
- Stalwart OAuth documentation: tokens (rotation, reuse detection) and scopes
  (`urn:ietf:params:oauth:scope:calendars` opens CalDAV).
- Better Auth `account` database hooks and `hooks.after`, version in `package-lock.json`.
