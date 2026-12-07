import { and, arrayContains, eq, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { membership, outOfOffice, user, webhook } from "@/db/schema";
import { logger } from "@/lib/logger";
import { oooPayloadSchema } from "../payload";
import { queueDeliveries, type EmitDeps } from "./emit";
import { personScope } from "./scoped";

/**
 * OOO_CREATED (API-014). Goes to the organization-wide webhooks, the subject's person-scope
 * webhooks, and the webhooks of every team the subject belongs to. Keyed by the entry id, so a
 * retried producer never duplicates deliveries.
 */
export async function emitOooCreated(deps: EmitDeps, oooId: string): Promise<number> {
  const forward = alias(user, "forward_user");
  const creator = alias(user, "creator_user");
  const [row] = await deps.db
    .select({ entry: outOfOffice, subject: user, forward: { name: forward.name, username: forward.username }, creatorName: creator.name })
    .from(outOfOffice)
    .innerJoin(user, eq(user.id, outOfOffice.userId))
    .leftJoin(forward, eq(forward.id, outOfOffice.forwardToUserId))
    .leftJoin(creator, eq(creator.id, outOfOffice.createdById))
    .where(eq(outOfOffice.id, oooId));
  if (!row) {
    logger.warn("webhook.emit_missing_ooo", { oooId });
    return 0;
  }
  const teams = await deps.db.select({ teamId: membership.teamId }).from(membership).where(eq(membership.userId, row.subject.id));
  const personal = and(personScope(), eq(webhook.ownerUserId, row.subject.id));
  const scope = or(eq(webhook.instanceWide, true), personal, teams.length ? inArray(webhook.teamId, teams.map((t) => t.teamId)) : undefined);
  const subscriptions = await deps.db
    .select({ id: webhook.id })
    .from(webhook)
    .where(and(eq(webhook.active, true), arrayContains(webhook.triggers, ["OOO_CREATED"]), scope));
  if (subscriptions.length === 0) return 0;

  const payload = oooPayloadSchema.parse({
    ooo: {
      id: row.entry.id,
      user: { id: row.subject.id, name: row.subject.name, username: row.subject.username },
      start: row.entry.startAt.toISOString(),
      end: row.entry.endAt.toISOString(),
      reason: row.entry.reason,
      notes: row.entry.notes,
      forwardTo: row.forward?.name != null && row.forward.username != null ? { name: row.forward.name, username: row.forward.username } : null,
      createdBy: row.creatorName == null ? null : { name: row.creatorName },
    },
  });
  const rows = await queueDeliveries(deps, subscriptions, "OOO_CREATED", payload, `ooo:${oooId}`);
  logger.info("webhook.emitted", { oooId, trigger: "OOO_CREATED", count: rows.length });
  return rows.length;
}
