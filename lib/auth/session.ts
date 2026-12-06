import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { mustSetUpTwoFactor } from "@/features/account/server/two-factor";
import { getEnv } from "@/lib/env";
import { getAuth } from "./server";

export type SessionData = NonNullable<Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>>;
export type SessionUser = SessionData["user"];

/**
 * Current session or null. Deduplicated per request. The cookie header comes from `cookies()`:
 * after a Server Action that changed the session cookie (turning two-factor on or off starts a new
 * session), Next.js re-renders the page with the updated cookies but the original `headers()`, which
 * still carry the ended session.
 */
export const getSession = cache(async (): Promise<SessionData | null> => {
  const requestHeaders = new Headers(await headers());
  const cookieHeader = (await cookies()).toString();
  if (cookieHeader) requestHeaders.set("cookie", cookieHeader);
  else requestHeaders.delete("cookie");
  return getAuth().api.getSession({ headers: requestHeaders });
});

/** Where a member goes when the instance requires two-factor and they have none (app/(auth)/two-factor/setup). */
export const TWO_FACTOR_SETUP_PATH = "/two-factor/setup";

/** The instance requires two-factor and this member has not set it up. Deduplicated per request. */
const setupPending = cache(async (user: SessionUser): Promise<boolean> => mustSetUpTwoFactor(getDb(), user, { oidcOnly: getEnv().OIDC_ONLY }));

/**
 * Signed in and not disabled, without the two-factor requirement: only for the two-factor setup
 * page and its actions, which a member must reach while the requirement holds them back.
 */
export async function requireSignedIn(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.user.disabledAt) redirect("/login?error=disabled");
  return session.user;
}

/**
 * Use at the top of every protected page, Server Action and route handler (ADR-0004):
 * authentication here, ownership/role checks right after in the caller. When the instance
 * requires two-factor, a member without it goes to setup first.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await requireSignedIn();
  if (await setupPending(user)) redirect(TWO_FACTOR_SETUP_PATH);
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user;
}

/**
 * For admin Server Actions: the admin user, or null so the action can return an error state
 * instead of redirecting mid-submit. The role comes from the session row's user, which is
 * re-read on every request (no cookie cache), so a demotion takes effect immediately.
 */
export async function requireAdminAction(): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session || session.user.disabledAt || session.user.role !== "admin") return null;
  if (await setupPending(session.user)) return null;
  return session.user;
}
