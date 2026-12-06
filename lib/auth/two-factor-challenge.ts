import { deleteSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";
import type { createAuthMiddleware } from "better-auth/api";

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/**
 * Sign-ins the two-factor plugin does not challenge by itself: it only steps in after a password
 * sign-in. An email sign-in link (and the automatic sign-in after an email check) would otherwise
 * skip the second factor. OAuth and OIDC sign-ins are left to the provider, which owns that login.
 */
const LINK_SIGN_IN_PATHS = new Set(["/magic-link/verify", "/verify-email"]);

/** The page that asks for the code (app/(auth)/two-factor). */
export const TWO_FACTOR_PAGE = "/two-factor";

// The plugin's own names and lifetime (better-auth/plugins/two-factor, constant.ts and index.ts):
// its verify endpoints read this signed cookie and these verification rows.
const TWO_FACTOR_COOKIE = "two_factor";
const CHALLENGE_MAX_AGE_SECONDS = 600;

export const isLinkSignIn = (path: string | undefined): boolean => LINK_SIGN_IN_PATHS.has(path ?? "");

/** Same-origin path of the link's `callbackURL`, for the code page's `next`. */
function nextPath(ctx: HookContext): string {
  const raw = (ctx.query as { callbackURL?: unknown } | undefined)?.callbackURL;
  if (typeof raw !== "string" || !raw) return "/dashboard";
  try {
    const url = new URL(raw, "http://local");
    return url.origin === "http://local" || url.origin === new URL(ctx.context.baseURL).origin ? `${url.pathname}${url.search}` : "/dashboard";
  } catch {
    return "/dashboard";
  }
}

/**
 * After an email-link sign-in, a member with two-factor on gets the plugin's challenge instead of
 * the session: the new session is deleted, the plugin's signed `two_factor` cookie and its
 * verification rows (identifier and attempt counter) are set exactly as its password-sign-in hook
 * sets them, and the browser goes to the code page. `/two-factor/verify-totp` and
 * `/two-factor/verify-backup-code` then complete the sign-in, with the plugin's attempt limits.
 */
export async function challengeLinkSignIn(ctx: HookContext) {
  const pending = ctx.context.newSession;
  if (!pending?.user.twoFactorEnabled) return;
  deleteSessionCookie(ctx, true);
  await ctx.context.internalAdapter.deleteSession(pending.session.token);
  ctx.context.setNewSession(null);

  const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE, { maxAge: CHALLENGE_MAX_AGE_SECONDS });
  const identifier = `2fa-${generateRandomString(20)}`;
  const expiresAt = new Date(Date.now() + CHALLENGE_MAX_AGE_SECONDS * 1000);
  await ctx.context.internalAdapter.createVerificationValue({ value: pending.user.id, identifier, expiresAt });
  await ctx.context.internalAdapter.createVerificationValue({ value: "0", identifier: `2fa-attempts-${identifier}`, expiresAt });
  await ctx.setSignedCookie(cookie.name, identifier, ctx.context.secret, cookie.attributes);

  if (!(ctx.query as { callbackURL?: unknown } | undefined)?.callbackURL) {
    return ctx.json({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
  }
  throw ctx.redirect(`${TWO_FACTOR_PAGE}?next=${encodeURIComponent(nextPath(ctx))}`);
}
