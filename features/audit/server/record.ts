import type { Database, Tx } from "@/db/client";
import { auditEvent } from "@/db/schema";
import { newId } from "@/lib/ids";
import { errorSummary, logger } from "@/lib/logger";

/**
 * Every action the audit log records (ADM-010, ADR-0017). Add a name here before writing it, so
 * the viewer's filter and the translations know it.
 */
export const AUDIT_ACTIONS = [
  "auth.sign_in",
  "auth.sign_in_failed",
  "auth.sign_out",
  "auth.two_factor_enabled",
  "auth.two_factor_disabled",
  "auth.two_factor_reset",
  "user.role_changed",
  "user.disabled",
  "user.enabled",
  "user.deleted",
  "user.invited",
  "team.created",
  "team.updated",
  "team.deleted",
  "team.member_added",
  "team.member_removed",
  "team.manager_changed",
  "app.created",
  "app.rotated",
  "app.revoked",
  "app.updated",
  "webhook.created",
  "webhook.updated",
  "webhook.deleted",
  "instance.settings_changed",
  "booking.reassigned",
  "ooo.created_by_admin",
  "ooo.updated_by_admin",
  "ooo.deleted_by_admin",
  "blocklist.added",
  "blocklist.removed",
  "booking.blocked",
  "impersonation.consent_changed",
  "impersonation.started",
  "impersonation.stopped",
  "impersonation.write",
  "sso.provider_added",
  "sso.provider_updated",
  "sso.provider_removed",
  "delegation.added",
  "delegation.updated",
  "delegation.removed",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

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
