import { count } from "drizzle-orm";
import type { Database } from "@/db/client";
import { user } from "@/db/schema";
import { resolveOidcOnly, resolveSignupMode } from "@/features/instance/defaults";
import { getInstanceSettings } from "@/features/instance/server/service";
import { decideSignup, type SignupMode } from "@/lib/auth/policy";
import type { Env } from "@/lib/env";
import { isMultiTenant } from "@/lib/tenant/mode";
import type { SingleSignOn, SocialProvider } from "../components/auth-forms";

export function enabledSocialProviders(env: Pick<Env, "oauth">): SocialProvider[] {
  return (["google", "microsoft"] as const).filter((provider) => env.oauth[provider] !== null);
}

/** The OIDC button (AUTH-007), when the provider is configured. */
export function singleSignOn(env: Pick<Env, "oidc">): SingleSignOn | null {
  return env.oidc ? { name: env.oidc.name } : null;
}

/** The sign-up mode in effect: the organization admin's choice (ADM-009), else SIGNUP_MODE. */
export async function effectiveSignupMode(db: Database, env: Pick<Env, "SIGNUP_MODE">): Promise<SignupMode> {
  return resolveSignupMode(await getInstanceSettings(db), env.SIGNUP_MODE);
}

export async function isSignupOpen(db: Database, env: Pick<Env, "SIGNUP_MODE">): Promise<boolean> {
  const [[{ value }], mode] = await Promise.all([db.select({ value: count() }).from(user), effectiveSignupMode(db, env)]);
  return decideSignup({ mode, existingUserCount: value, firstAccountAdmin: !isMultiTenant() }).allowed;
}

/**
 * Whether /signup offers something /login does not: an account made with an email address. With
 * sign-up closed, or through the identity provider only, /signup ends at the same sign-in.
 */
export async function offersSignUp(db: Database, env: Pick<Env, "SIGNUP_MODE" | "OIDC_ONLY">): Promise<boolean> {
  return !env.OIDC_ONLY && (await isSignupOpen(db, env));
}

/**
 * OAuth buttons to show: configured providers the admin hasn't hidden (ADM-009); none when the
 * organization signs in through the identity provider only (its choice, else OIDC_ONLY).
 */
export async function visibleSocialProviders(db: Database, env: Pick<Env, "oauth" | "OIDC_ONLY" | "oidc">): Promise<SocialProvider[]> {
  const settings = await getInstanceSettings(db);
  if (resolveOidcOnly(settings, env)) return [];
  const hidden = { google: settings.oauthGoogleHidden, microsoft: settings.oauthMicrosoftHidden };
  return enabledSocialProviders(env).filter((provider) => !hidden[provider]);
}
