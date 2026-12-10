import "server-only";
import { getIP } from "better-auth/api";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { mustSetUpTwoFactor } from "@/features/account/server/two-factor";
import { REQUEST_PATH_HEADER, twoFactorSetupHref } from "@/features/account/two-factor-policy";
import { recordAudit } from "@/features/audit/server/record";
import { endImpersonatedSession } from "@/features/impersonation/server/service";
import { organizationEnv } from "@/features/instance/server/service";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { type ActionAccess, actionVerdict, auditActorFromSession, impersonationStatus, isServerActionRequest, type Refusal, refusalHref } from "./impersonation-policy";
import { getAuth } from "./server";

export type SessionData = NonNullable<Awaited<ReturnType<Awaited<ReturnType<typeof getAuth>>["api"]["getSession"]>>>;
export type SessionUser = SessionData["user"];

/**
 * Current session or null. Deduplicated per request. The cookie header comes from `cookies()`:
 * after a Server Action that changed the session cookie (turning two-factor on or off starts a new
 * session), Next.js re-renders the page with the updated cookies but the original `headers()`, which
 * still carry the ended session. An impersonated session (ADM-016) that is over (its hour, the
 * member's consent, the member's role or status) is ended here and counts as no session.
 */
export const getSession = cache(async (): Promise<SessionData | null> => {
  const requestHeaders = new Headers(await headers());
  const cookieHeader = (await cookies()).toString();
  if (cookieHeader) requestHeaders.set("cookie", cookieHeader);
  else requestHeaders.delete("cookie");
  const session = await (await getAuth()).api.getSession({ headers: requestHeaders });
  if (session && impersonationStatus(session, requestTime()).kind === "ended") {
    await endImpersonatedSession(getDb(), session.session.token, "ended");
    return null;
  }
  return session;
});

/**
 * The organization requires two-factor and this member has not set it up (never while it signs in
 * through the identity provider only, its choice or OIDC_ONLY). Deduplicated per request.
 */
export const twoFactorSetupPending = cache(async (user: SessionUser): Promise<boolean> => {
  const db = getDb();
  return mustSetUpTwoFactor(db, user, { oidcOnly: (await organizationEnv(db, getEnv())).OIDC_ONLY });
});

/** Who is acting, for the audit log: the member, with the admin behind an impersonated session. */
export async function currentAuditActor() {
  const session = await getSession();
  return session ? auditActorFromSession(session) : null;
}

/** One `impersonation.write` per Server Action call, however many helpers check the session. */
const recordImpersonatedChange = cache(async (sessionId: string, actionId: string, path: string | null) => {
  const session = await getSession();
  if (!session || session.session.id !== sessionId) return;
  const requestHeaders = await headers();
  const actor = auditActorFromSession(session);
  await recordAudit(getDb(), {
    action: "impersonation.write",
    actor,
    target: { type: "user", id: session.user.id, label: actor.label },
    data: { action: actionId, path },
    ip: getIP(requestHeaders, (await getAuth()).options),
    userAgent: requestHeaders.get("user-agent"),
  });
});

/**
 * ADM-016: what an admin signed in as a member may do with this request. Page renders always pass;
 * a Server Action (a POST carrying `next-action`, or a form body) that changes something is refused while viewing
 * only, and recorded when changes are allowed; one that touches the account's own security is
 * refused either way. A refusal goes back to the page, marked, and the banner says why.
 */
async function enforceImpersonation(session: SessionData, access: ActionAccess): Promise<void> {
  const status = impersonationStatus(session, requestTime());
  if (status.kind !== "active") return;
  const requestHeaders = await headers();
  // A form posted before JavaScript loads runs its action without `next-action`; it counts too.
  const verdict = actionVerdict({ status, serverAction: isServerActionRequest(requestHeaders), access });
  if (verdict === "allow") return;
  const path = requestHeaders.get(REQUEST_PATH_HEADER);
  if (verdict === "record") return recordImpersonatedChange(session.session.id, requestHeaders.get("next-action") ?? "form", path);
  redirect(refusalHref(path, verdict));
}

/**
 * For route handlers that change something with the session cookie (calendar connections): the
 * refusal for an impersonated session that may not, or null (a change by an admin with changes
 * allowed is recorded).
 */
export async function impersonationRefusal(session: SessionData, path: string): Promise<Refusal | null> {
  const status = impersonationStatus(session, requestTime());
  if (status.kind !== "active") return null;
  if (!status.write) return "read_only";
  await recordImpersonatedChange(session.session.id, "", path);
  return null;
}

type Access = {
  /**
   * What a Server Action does: "write" (the default) changes something, "read" only reads (a
   * preview, candidates loaded on demand), "account" changes the account's own security (consent,
   * two-factor, deleting the account), which an admin signed in as the member never may.
   */
  access?: ActionAccess;
};

async function requireSignedInSession({ access = "write" }: Access = {}): Promise<SessionData> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.user.disabledAt) redirect("/login?error=disabled");
  await enforceImpersonation(session, access);
  return session;
}

/**
 * Signed in and not disabled, without the two-factor requirement: only for the two-factor setup
 * page and its actions, which a member must reach while the requirement holds them back.
 */
export async function requireSignedIn(options?: Access): Promise<SessionUser> {
  return (await requireSignedInSession(options)).user;
}

async function requireUserSession(options?: Access): Promise<SessionData> {
  const session = await requireSignedInSession(options);
  if (await twoFactorSetupPending(session.user)) redirect(twoFactorSetupHref((await headers()).get(REQUEST_PATH_HEADER)));
  return session;
}

/**
 * Use at the top of every protected page, Server Action and route handler (ADR-0004):
 * authentication here, ownership/role checks right after in the caller. When the instance
 * requires two-factor, a member without it goes to setup first. While an admin is signed in as the
 * member (ADM-016), Server Actions follow `access`.
 */
export async function requireUser(options?: Access): Promise<SessionUser> {
  return (await requireUserSession(options)).user;
}

/** An impersonated session never has admin powers, whatever the member's role became meanwhile. */
export async function requireAdmin(): Promise<SessionUser> {
  const session = await requireUserSession();
  if (session.user.role !== "admin" || session.session.impersonatedBy) redirect("/home");
  return session.user;
}

/**
 * For admin Server Actions: the admin user, or null so the action can return an error state
 * instead of redirecting mid-submit. The role comes from the session row's user, which is
 * re-read on every request (no cookie cache), so a demotion takes effect immediately.
 */
export async function requireAdminAction(): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session || session.user.disabledAt || session.user.role !== "admin" || session.session.impersonatedBy) return null;
  if (await twoFactorSetupPending(session.user)) return null;
  return session.user;
}
