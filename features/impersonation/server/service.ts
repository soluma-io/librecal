import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { auditEvent, session, user } from "@/db/schema";
import { type AuditActor, recordAudit, recordAuditSafely } from "@/features/audit/server/record";
import { asConsent, type ImpersonationConsent, type ImpersonationMode, isConsentLowered } from "@/lib/auth/impersonation-policy";

/** Impersonation (ADM-016, ADR-0022): the member's consent, their history, and ending sessions. */

type RequestMeta = { ip?: string | null; userAgent?: string | null };

/**
 * Sets the member's consent. Lowering it ends every running impersonation of them at once (their
 * impersonated sessions are deleted); the change and each ended session are audited in the same
 * transaction. Returns whether anything changed and how many sessions ended.
 */
export async function changeImpersonationConsent(
  db: Database,
  { actor, to, meta = {} }: { actor: AuditActor & { id: string }; to: ImpersonationConsent; meta?: RequestMeta },
): Promise<{ changed: boolean; ended: number }> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ consent: user.impersonationConsent }).from(user).where(eq(user.id, actor.id)).for("update");
    if (!row) return { changed: false, ended: 0 };
    const from = asConsent(row.consent);
    if (from === to) return { changed: false, ended: 0 };
    await tx.update(user).set({ impersonationConsent: to }).where(eq(user.id, actor.id));
    const target = { type: "user", id: actor.id, label: actor.label };
    await recordAudit(tx, { action: "impersonation.consent_changed", actor, target, data: { from, to }, ...meta });
    if (!isConsentLowered(from, to)) return { changed: true, ended: 0 };
    const ended = await tx
      .delete(session)
      .where(and(eq(session.userId, actor.id), isNotNull(session.impersonatedBy)))
      .returning({ impersonatedBy: session.impersonatedBy });
    for (const { impersonatedBy } of ended) {
      await recordAudit(tx, { action: "impersonation.stopped", actor, target, data: { reason: "consent_lowered", impersonatorId: impersonatedBy }, ...meta });
    }
    return { changed: true, ended: ended.length };
  });
}

/**
 * Ends one impersonated session that is over (its hour ran out, consent went, the member became an
 * admin or was disabled). Audited once: a session another request already removed records nothing.
 */
export async function endImpersonatedSession(db: Database, token: string, reason: "expired" | "ended"): Promise<void> {
  const [gone] = await db
    .delete(session)
    .where(and(eq(session.token, token), isNotNull(session.impersonatedBy)))
    .returning({ userId: session.userId, impersonatedBy: session.impersonatedBy });
  if (!gone?.impersonatedBy) return;
  await recordAuditSafely(db, {
    action: "impersonation.stopped",
    actor: null,
    target: { type: "user", id: gone.userId },
    data: { reason, impersonatorId: gone.impersonatedBy },
  });
}

export type ImpersonationRecord = { at: Date; admin: string; mode: ImpersonationMode; reason: string | null };

/** The latest times an admin signed in as this member, newest first (Settings > Security). */
export async function listImpersonationHistory(db: Database, userId: string, limit = 10): Promise<ImpersonationRecord[]> {
  const rows = await db
    .select({ at: auditEvent.at, actorLabel: auditEvent.actorLabel, data: auditEvent.data })
    .from(auditEvent)
    .where(and(eq(auditEvent.action, "impersonation.started"), eq(auditEvent.targetType, "user"), eq(auditEvent.targetId, userId)))
    .orderBy(desc(auditEvent.at), desc(auditEvent.id))
    .limit(limit);
  return rows.map((row) => ({
    at: row.at,
    admin: row.actorLabel ?? "",
    mode: row.data.mode === "write" ? "write" : "read",
    reason: typeof row.data.reason === "string" ? row.data.reason : null,
  }));
}

/** The member's current consent. */
export async function getImpersonationConsent(db: Database, userId: string): Promise<ImpersonationConsent> {
  const [row] = await db.select({ consent: user.impersonationConsent }).from(user).where(eq(user.id, userId));
  return asConsent(row?.consent);
}

/** The admin's display name for the banner. */
export async function personName(db: Database, id: string): Promise<string | null> {
  const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, id));
  return row?.name ?? null;
}
