/**
 * Impersonation (ADM-016, ADR-0022), the pure decisions: who may sign in as whom, whether an
 * impersonated session is still running and what it may do. No I/O; the Better Auth plugin
 * (`impersonation.ts`) and the session helpers (`session.ts`) act on these answers.
 */

/** An impersonated session lasts one hour at most, whatever its expiry says. */
export const IMPERSONATION_SECONDS = 60 * 60;

export const IMPERSONATION_CONSENTS = ["none", "read", "write"] as const;
export type ImpersonationConsent = (typeof IMPERSONATION_CONSENTS)[number];
export type ImpersonationMode = "read" | "write";

/** The query parameter a refused change comes back with; the banner explains it. */
export const IMPERSONATION_PARAM = "impersonation";

const RANK: Record<ImpersonationConsent, number> = { none: 0, read: 1, write: 2 };

export const asConsent = (value: unknown): ImpersonationConsent =>
  (IMPERSONATION_CONSENTS as readonly unknown[]).includes(value) ? (value as ImpersonationConsent) : "none";

/** The member now allows less than before: running impersonations end. */
export const isConsentLowered = (from: ImpersonationConsent, to: ImpersonationConsent): boolean => RANK[to] < RANK[from];

type Person = { id: string; role?: string | null; disabledAt?: Date | null };
export type ImpersonationTarget = Person & { impersonationConsent?: string | null };

export type StartRefusal = "NOT_ADMIN" | "NOT_FOUND" | "SELF" | "TARGET_ADMIN" | "TARGET_DISABLED" | "NO_CONSENT" | "WRITE_NOT_ALLOWED";

/**
 * Whether `actor` may sign in as `target` in `mode`. The actor is an active admin acting from their
 * own session (never from an impersonated one); the target is an active member, not an admin, who
 * allowed it, and allowed changes when `mode` is "write".
 */
export function decideStart({ actor, target, mode }: {
  actor: Person & { impersonating: boolean };
  target: ImpersonationTarget | null;
  mode: ImpersonationMode;
}): { ok: true } | { ok: false; reason: StartRefusal } {
  if (actor.role !== "admin" || actor.disabledAt || actor.impersonating) return { ok: false, reason: "NOT_ADMIN" };
  if (!target) return { ok: false, reason: "NOT_FOUND" };
  if (target.id === actor.id) return { ok: false, reason: "SELF" };
  if (target.role === "admin") return { ok: false, reason: "TARGET_ADMIN" };
  if (target.disabledAt) return { ok: false, reason: "TARGET_DISABLED" };
  const consent = asConsent(target.impersonationConsent);
  if (consent === "none") return { ok: false, reason: "NO_CONSENT" };
  if (mode === "write" && consent !== "write") return { ok: false, reason: "WRITE_NOT_ALLOWED" };
  return { ok: true };
}

/** The admin's user page offers "Sign in as" only where `decideStart` could say yes. */
export const canOfferImpersonation = ({ self, target }: { self: boolean; target: ImpersonationTarget }): boolean =>
  !self && target.role !== "admin" && !target.disabledAt && asConsent(target.impersonationConsent) !== "none";

export type SessionShape = {
  session: { impersonatedBy?: string | null; impersonationWrite?: boolean | null; createdAt: Date; expiresAt: Date };
  user: { id: string; name?: string | null; email?: string | null; role?: string | null; disabledAt?: Date | null; impersonationConsent?: string | null };
};

export type ImpersonationStatus =
  | { kind: "none" }
  | { kind: "ended" }
  | { kind: "active"; impersonatorId: string; write: boolean; endsAt: Date };

/**
 * A session's impersonation state at `now`. It has ended at the earlier of its expiry and an hour
 * after it started, and at once when the member withdrew consent, became an admin or was disabled.
 * Changes need both the session's choice and the member's current consent.
 */
export function impersonationStatus({ session, user }: SessionShape, now: number): ImpersonationStatus {
  if (!session.impersonatedBy) return { kind: "none" };
  const endsAt = Math.min(session.expiresAt.getTime(), session.createdAt.getTime() + IMPERSONATION_SECONDS * 1000);
  const consent = asConsent(user.impersonationConsent);
  if (now >= endsAt || consent === "none" || user.role === "admin" || user.disabledAt) return { kind: "ended" };
  return { kind: "active", impersonatorId: session.impersonatedBy, write: Boolean(session.impersonationWrite) && consent === "write", endsAt: new Date(endsAt) };
}

export type Refusal = "read_only" | "account_security";

/** Better Auth endpoints an impersonated session may always use. */
const ALWAYS_ALLOWED = new Set(["/get-session", "/sign-out", "/impersonation/stop", "/ok", "/error"]);

/**
 * How the member signs in and who they are: never changed by an admin signed in as them, even with
 * changes allowed (passwords, two-factor, email, sessions, linked sign-in accounts and their tokens,
 * deleting the account, starting another impersonation).
 */
const ACCOUNT_SECURITY = [
  "/change-password",
  "/set-password",
  "/reset-password",
  "/request-password-reset",
  "/verify-password",
  "/change-email",
  "/delete-user",
  "/two-factor/",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/update-session",
  "/link-social",
  "/unlink-account",
  "/oauth2/link",
  "/get-access-token",
  "/refresh-token",
  "/account-info",
  "/impersonation/start",
];

const isAccountSecurity = (path: string) => ACCOUNT_SECURITY.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)));

/** What an impersonated session may do on a Better Auth endpoint (read-only: nothing but the basics). */
export function authEndpointVerdict(path: string, write: boolean): "allow" | Refusal {
  if (ALWAYS_ALLOWED.has(path)) return "allow";
  if (!write) return "read_only";
  return isAccountSecurity(path) ? "account_security" : "allow";
}

/**
 * What a Server Action is: a change (the default), a read (a preview, a list loaded on demand) or a
 * change to the account's own security (consent, two-factor, deleting the account).
 */
export type ActionAccess = "write" | "read" | "account";

/** The request's method, set by the proxy (Server Components can't read it otherwise). */
export const REQUEST_METHOD_HEADER = "x-meetpad-method";

/**
 * Whether a request may run a Server Action, judged the way Next.js does: one sent by the client
 * runtime carries `next-action`; a form posted before JavaScript loads carries only a form body
 * (the action id is a form field). Either must count, or a form posted without the header would
 * pass as a page render. A form body counts only on a POST: when an action redirects, Next.js
 * renders the target with a GET that drops `next-action` but keeps the action's other headers,
 * its content type included. Fails closed: without the proxy's method header, a form body counts.
 */
export function isServerActionRequest(headers: Headers): boolean {
  if (headers.has("next-action")) return true;
  const method = headers.get(REQUEST_METHOD_HEADER);
  if (method !== null && method.toUpperCase() !== "POST") return false;
  const type = headers.get("content-type")?.toLowerCase() ?? "";
  return type.startsWith("multipart/form-data") || type.startsWith("application/x-www-form-urlencoded");
}

/** What to do with a request under `status`: page renders always pass; Server Actions are judged. */
export function actionVerdict({ status, serverAction, access }: { status: ImpersonationStatus; serverAction: boolean; access: ActionAccess }): "allow" | "record" | Refusal {
  if (status.kind !== "active" || !serverAction || access === "read") return "allow";
  if (access === "account") return "account_security";
  return status.write ? "record" : "read_only";
}

const REFUSAL_PARAM: Record<Refusal, string> = { read_only: "read-only", account_security: "account" };

/**
 * Where a refused Server Action sends the browser: the page it came from (a same-site path only),
 * marked so the banner says why nothing changed.
 */
export function refusalHref(requestPath: string | null | undefined, refusal: Refusal): string {
  const path = requestPath && requestPath.startsWith("/") && !requestPath.startsWith("//") ? requestPath : "/home";
  const url = new URL(path, "http://local");
  url.searchParams.set(IMPERSONATION_PARAM, REFUSAL_PARAM[refusal]);
  return `${url.pathname}${url.search}`;
}

/** The audit actor for whoever holds `session`: the member, and the admin behind it when impersonated. */
export function auditActorFromSession({ session, user }: { session: { impersonatedBy?: string | null }; user: { id: string; name?: string | null; email?: string | null } }) {
  const label = user.name && user.email ? `${user.name} <${user.email}>` : (user.email ?? user.name ?? "");
  return { id: user.id, label, impersonatorId: session.impersonatedBy ?? null };
}
