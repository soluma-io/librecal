import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { team, user } from "@/db/schema";
import { type AuditAction, actorLabel, recordAudit } from "@/features/audit/server/record";
import { type AuditSource, sourceFields } from "@/features/audit/server/source";

/**
 * Audit events about a team (ADM-010, ADR-0017): written in the transaction of the change, with
 * the team as the target. Data holds ids, names of changed fields and counts, never values a
 * person typed beyond an email address.
 */

/**
 * The names of the keys of `next` whose values differ from `before` (compared as JSON). A key set
 * to `undefined` is left alone by the update, so it never counts.
 */
export function changedKeys(before: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return Object.keys(next).filter((key) => next[key] !== undefined && JSON.stringify(before[key] ?? null) !== JSON.stringify(next[key] ?? null));
}

/** `Name <email>` of an account, or null when there is none. */
export async function personLabel(db: DbOrTx, userId: string): Promise<string | null> {
  const [row] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
  return row ? actorLabel(row) : null;
}

/** Appends one event with the team as its target; the team's name is read when not given. */
export async function recordTeamEvent(
  db: DbOrTx,
  source: AuditSource,
  action: AuditAction,
  target: { id: string; name?: string | null },
  data: Record<string, unknown> = {},
): Promise<void> {
  const name = target.name !== undefined ? target.name : ((await db.select({ name: team.name }).from(team).where(eq(team.id, target.id)))[0]?.name ?? null);
  await recordAudit(db, {
    action,
    ...sourceFields(source),
    target: { type: "team", id: target.id, label: name },
    data: { ...(source.viaApp && { viaApp: true }), ...data },
  });
}
