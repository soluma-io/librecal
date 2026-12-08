import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { user } from "@/db/schema";
import { type AuditActor, recordAuditSafely } from "@/features/audit/server/record";
import { auditActorOf } from "@/features/audit/server/source";
import { resolveClientIp } from "@/lib/security/client-ip";
import { OIDC_PROVIDER_ID } from "./oidc";

/**
 * The audit log's sign-in, sign-out and two-factor events (ADM-010, ADR-0017), including refused
 * passwords and refused two-factor codes at sign-in.
 *
 * Sign-ins are recorded by a plugin after-hook, not by a session-create database hook: the
 * two-factor plugin (and our email-link challenge) delete the first-factor session when a code is
 * still owed, and turning two-factor on or off replaces the session, so "a session was created"
 * is not "someone signed in". Plugin after-hooks run after Better Auth's user hook and after the
 * plugins listed before this one, so `newSession` is final here: set only when the sign-in
 * completed, null while a code is pending.
 */

const SIGN_IN_PATHS: Record<string, string> = {
  "/sign-in/email": "password",
  "/magic-link/verify": "email_link",
  "/verify-email": "email_link",
};

const TWO_FACTOR_VERIFY_PATHS = new Set(["/two-factor/verify-totp", "/two-factor/verify-backup-code", "/two-factor/verify-otp"]);

/** How a sign-in path signs people in, or null when the path doesn't sign anyone in. */
export function signInMethod(path: string | undefined, params?: unknown): string | null {
  if (!path) return null;
  if (path in SIGN_IN_PATHS) return SIGN_IN_PATHS[path];
  if (path.startsWith("/sso/")) return "sso";
  if (path === "/callback/:id") {
    const id = (params as { id?: unknown } | undefined)?.id;
    if (typeof id !== "string" || !id) return null;
    return id === OIDC_PROVIDER_ID ? "oidc" : `social:${id}`;
  }
  return null;
}

export const isTwoFactorVerify = (path: string | undefined): boolean => TWO_FACTOR_VERIFY_PATHS.has(path ?? "");

type Person = { id: string; name?: string | null; email?: string | null };
type SessionRow = { userId: string; ipAddress?: string | null; userAgent?: string | null; impersonatedBy?: string | null };
type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

const requestHeaders = (ctx: { request?: Request; headers?: Headers }): Headers | undefined => ctx.request?.headers ?? ctx.headers;

/** Where a request came from: the client address per TRUSTED_PROXIES and the user agent. */
export function requestOrigin(ctx: { request?: Request; headers?: Headers }, trustedProxies: readonly string[]) {
  const headers = requestHeaders(ctx);
  return { ip: resolveClientIp(headers, trustedProxies), userAgent: headers?.get("user-agent")?.slice(0, 500) ?? null };
}

const emailOf = (body: unknown): string | null => {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;
};

/** A refused password sign-in: the address tried and the refusal's code, never the password. */
export async function recordSignInFailed(db: Database, ctx: HookContext, code: string, trustedProxies: readonly string[]): Promise<void> {
  const email = emailOf(ctx.body);
  await recordAuditSafely(db, {
    action: "auth.sign_in_failed",
    actor: null,
    target: email ? { type: "email", id: email, label: email } : null,
    data: { code },
    ...requestOrigin(ctx, trustedProxies),
  });
}

const errorCode = (error: unknown): string => {
  if (!isAPIError(error)) return "UNKNOWN";
  return (error.body as { code?: string } | undefined)?.code ?? String(error.status);
};

async function recordSignIn(db: Database, session: { session: SessionRow; user: Person }, method: string): Promise<void> {
  if (session.session.impersonatedBy) return; // the impersonation records its own start
  await recordAuditSafely(db, {
    action: "auth.sign_in",
    actor: auditActorOf(session.user),
    target: { type: "user", id: session.user.id, label: session.user.email ?? null },
    data: { method },
    ip: session.session.ipAddress || null,
    userAgent: session.session.userAgent || null,
  });
}

async function recordTwoFactor(db: Database, ctx: HookContext, person: Person, enabled: boolean, trustedProxies: readonly string[]) {
  await recordAuditSafely(db, {
    action: enabled ? "auth.two_factor_enabled" : "auth.two_factor_disabled",
    actor: auditActorOf(person),
    target: { type: "user", id: person.id, label: person.email ?? null },
    ...requestOrigin(ctx, trustedProxies),
  });
}

/** The cookie the two-factor plugin keeps the sign-in challenge in (between the first factor and the code). */
const TWO_FACTOR_CHALLENGE_COOKIE = "two_factor";

/**
 * Whose sign-in a two-factor code is for, read before the endpoint runs: a wrong code can use up
 * the challenge (too many attempts), and then it no longer names anyone afterwards. Keyed by the
 * request (or the headers of a server-side call), which the before and after hooks share.
 */
const challengeOwners = new WeakMap<object, string>();
const requestKey = (ctx: { request?: Request; headers?: Headers }): object | undefined => ctx.request ?? ctx.headers;

async function rememberChallengeOwner(ctx: HookContext): Promise<void> {
  const key = requestKey(ctx);
  if (!key) return;
  const cookie = ctx.context.createAuthCookie(TWO_FACTOR_CHALLENGE_COOKIE);
  const signed = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
  if (!signed) return;
  const challenge = await ctx.context.internalAdapter.findVerificationValue(signed);
  if (challenge && new Date(challenge.expiresAt).getTime() > Date.now()) challengeOwners.set(key, challenge.value);
}

/**
 * A refused two-factor code at sign-in: the person whose challenge it was and the refusal's code,
 * never the code typed. A code refused while setting two-factor up (the request has a session) or
 * sent without a challenge is not a sign-in and is not recorded.
 */
async function recordTwoFactorRefused(db: Database, ctx: HookContext, code: string, trustedProxies: readonly string[]): Promise<void> {
  const key = requestKey(ctx);
  const userId = key ? challengeOwners.get(key) : undefined;
  if (!userId || ctx.context.session) return;
  const [person] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  await recordAuditSafely(db, {
    action: "auth.sign_in_failed",
    actor: null,
    target: { type: "user", id: userId, label: person?.email ?? null },
    data: { method: "two_factor", code },
    ...requestOrigin(ctx, trustedProxies),
  });
}

/**
 * A code that completed a sign-in versus one that confirmed two-factor setup: the plugin checks a
 * code against the request's session when there is one (setup, which also replaces the session)
 * and against the sign-in challenge cookie otherwise, and leaves the session it found on the context.
 */
async function afterTwoFactorCode(db: Database, ctx: HookContext, trustedProxies: readonly string[]) {
  const returned = ctx.context.returned;
  if (isAPIError(returned)) return recordTwoFactorRefused(db, ctx, errorCode(returned), trustedProxies);
  const fresh = ctx.context.newSession;
  if (!fresh) return;
  const existing = ctx.context.session;
  if (!existing) return recordSignIn(db, fresh, "two_factor");
  if (ctx.path === "/two-factor/verify-totp") return recordTwoFactor(db, ctx, existing.user, true, trustedProxies);
}

/** The plugin that records sign-ins, refused password sign-ins and codes, and two-factor changes. */
export function auditPlugin(db: Database, trustedProxies: readonly string[]): BetterAuthPlugin {
  return {
    id: "audit",
    hooks: {
      before: [
        {
          matcher: (ctx) => isTwoFactorVerify(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            try {
              await rememberChallengeOwner(ctx);
            } catch {
              // Only the audit row loses its person; the sign-in itself goes on.
            }
          }),
        },
      ],
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned;
            if (ctx.path === "/sign-in/email" && isAPIError(returned)) return recordSignInFailed(db, ctx, errorCode(returned), trustedProxies);
            if (isTwoFactorVerify(ctx.path)) return afterTwoFactorCode(db, ctx, trustedProxies);
            if (ctx.path === "/two-factor/disable") {
              if (!isAPIError(returned) && ctx.context.session) await recordTwoFactor(db, ctx, ctx.context.session.user, false, trustedProxies);
              return;
            }
            const method = signInMethod(ctx.path, ctx.params);
            const fresh = ctx.context.newSession;
            if (method && fresh) await recordSignIn(db, fresh, method);
          }),
        },
      ],
    },
  };
}

/** `session.delete.after`: a session ended by signing out (not one replaced or revoked). */
export async function recordSignOut(db: Database, session: SessionRow, context: { path?: string; request?: Request; headers?: Headers } | null | undefined, trustedProxies: readonly string[]) {
  if (context?.path !== "/sign-out" || session.impersonatedBy) return;
  const [person] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, session.userId));
  const actor: AuditActor = person ? auditActorOf(person) : { id: session.userId };
  await recordAuditSafely(db, {
    action: "auth.sign_out",
    actor,
    target: { type: "user", id: session.userId, label: person?.email ?? null },
    ...requestOrigin(context, trustedProxies),
  });
}
