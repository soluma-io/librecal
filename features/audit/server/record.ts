import type { Database, Tx } from "@/db/client";
import { auditEvent } from "@/db/schema";
import { newId } from "@/lib/ids";
import { errorSummary, logger } from "@/lib/logger";
import type { AuditAction } from "../actions";

export { AUDIT_ACTIONS, type AuditAction } from "../actions";

export type AuditActor = {
  id: string;
  /** Name and email, e.g. `Ada Lovelace <ada@example.com>`. */
  label?: string | null;
  /** The admin behind an impersonated session. */
  impersonatorId?: string | null;
};

export type AuditInput = {
  action: AuditAction;
  /** null for the system. */
  actor: AuditActor | null;
  target?: { type: string; id: string; label?: string | null } | null;
  /** Never secrets: no tokens, keys, passwords or codes. */
  data?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
  /** Injected in tests; defaults to the database clock. */
  at?: Date;
};

export const actorLabel = (u: { name?: string | null; email?: string | null }): string =>
  u.name && u.email ? `${u.name} <${u.email}>` : (u.email ?? u.name ?? "");

/**
 * Appends one audit event. Pass the transaction when the change it records runs in one, so both
 * commit or neither does. Throws on failure; see `recordAuditSafely` for paths that must not fail.
 */
export async function recordAudit(db: Database | Tx, input: AuditInput): Promise<void> {
  await db.insert(auditEvent).values({
    id: newId(),
    ...(input.at && { at: input.at }),
    action: input.action,
    actorId: input.actor?.id ?? null,
    actorLabel: input.actor?.label ?? null,
    impersonatorId: input.actor?.impersonatorId ?? null,
    targetType: input.target?.type ?? null,
    targetId: input.target?.id ?? null,
    targetLabel: input.target?.label ?? null,
    ip: input.ip ?? null,
    userAgent: input.userAgent?.slice(0, 500) ?? null,
    data: input.data ?? {},
  });
}

/**
 * For events recorded after the change already committed (a sign-in, an email sent): a failed
 * write is logged, never thrown, so it can't undo or break what already happened.
 */
export async function recordAuditSafely(db: Database | Tx, input: AuditInput): Promise<void> {
  try {
    await recordAudit(db, input);
  } catch (error) {
    logger.error("audit.write_failed", { action: input.action, ...errorSummary(error) });
  }
}
