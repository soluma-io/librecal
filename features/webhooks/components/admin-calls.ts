import "server-only";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { eventType, team, user, webhook, webhookDelivery } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { newId } from "@/lib/ids";
import type { DeliveryFacts } from "../overview";
import { buildEnvelope, type SubscribableTrigger } from "../payload";
import { emitPing } from "../server/emit";
import { HEALTH_WINDOW } from "../server/overview";
import {
  deleteIn,
  generateWebhookSecret,
  listDeliveriesIn,
  resetDeliveryIn,
  rollSecretIn,
  sealSecret,
  updateIn,
  type WebhookPatch,
  type WebhookScope,
} from "../server/scoped";
import { createWebhook, MAX_WEBHOOKS_PER_USER, WebhookError } from "../server/service";
import { MAX_WEBHOOKS_PER_TEAM } from "../server/team-service";
import { type ScopeNames, scopeOfRow, type WebhookScopeRef } from "./webhook-scope";

/**
 * Every server call of Administration > Integrations > Webhooks, in one place. The pages and
 * actions use only these. The callers check that the person is an admin. Each function maps a
 * webhook of any scope onto the webhook services; when the services take the scope themselves,
 * these become one-line calls.
 */

export type AdminWebhook = {
  id: string;
  url: string;
  triggers: string[];
  active: boolean;
  scope: WebhookScopeRef;
  createdAt: Date;
};

const columns = {
  id: webhook.id,
  url: webhook.url,
  triggers: webhook.triggers,
  active: webhook.active,
  instanceWide: webhook.instanceWide,
  teamId: webhook.teamId,
  eventTypeId: webhook.eventTypeId,
  ownerUserId: webhook.ownerUserId,
  createdAt: webhook.createdAt,
};

type Row = Pick<typeof webhook.$inferSelect, keyof typeof columns>;
const toWebhook = (r: Row): AdminWebhook => ({
  id: r.id,
  url: r.url,
  triggers: r.triggers,
  active: r.active,
  scope: scopeOfRow(r),
  createdAt: r.createdAt,
});

/** The services' own scope for a row: a team's, or its owner's (person, event type, organization). */
const serviceScope = (r: Pick<Row, "teamId" | "ownerUserId">): WebhookScope =>
  r.teamId ? { kind: "team", teamId: r.teamId } : { kind: "user", userId: r.ownerUserId };

async function rowOf(db: Database, id: string): Promise<Row> {
  const [row] = await db.select(columns).from(webhook).where(eq(webhook.id, id));
  if (!row) throw new WebhookError("NOT_FOUND");
  return row;
}

/** Every webhook on the server, oldest first. */
export async function listAllWebhooks(db: Database): Promise<AdminWebhook[]> {
  const rows = await db.select(columns).from(webhook).orderBy(asc(webhook.createdAt), asc(webhook.id));
  return rows.map(toWebhook);
}

export async function findWebhook(db: Database, id: string): Promise<AdminWebhook | null> {
  const [row] = await db.select(columns).from(webhook).where(eq(webhook.id, id));
  return row ? toWebhook(row) : null;
}

/** Each webhook's latest deliveries, newest first (for its status and last delivery). */
export async function latestDeliveries(db: Database, ids: readonly string[]): Promise<Record<string, DeliveryFacts[]>> {
  if (ids.length === 0) return {};
  const ranked = db
    .select({
      webhookId: webhookDelivery.webhookId,
      status: webhookDelivery.status,
      attempts: webhookDelivery.attempts,
      responseStatus: webhookDelivery.responseStatus,
      error: webhookDelivery.error,
      createdAt: webhookDelivery.createdAt,
      rank: sql<number>`row_number() over (partition by ${webhookDelivery.webhookId} order by ${webhookDelivery.createdAt} desc, ${webhookDelivery.id} desc)`.as(
        "rank",
      ),
    })
    .from(webhookDelivery)
    .where(inArray(webhookDelivery.webhookId, [...ids]))
    .as("ranked");
  const rows = await db
    .select()
    .from(ranked)
    .where(lte(ranked.rank, HEALTH_WINDOW))
    .orderBy(ranked.webhookId, ranked.rank);
  const out: Record<string, DeliveryFacts[]> = {};
  for (const { webhookId, rank: _rank, ...facts } of rows) (out[webhookId] ??= []).push(facts);
  return out;
}

/** A webhook's latest deliveries for its page. */
export async function webhookDeliveries(db: Database, id: string, limit = 50) {
  const row = await rowOf(db, id);
  return listDeliveriesIn(db, serviceScope(row), id, limit);
}

export type ScopeChoices = {
  teams: { id: string; name: string }[];
  people: { id: string; name: string; email: string }[];
  eventTypes: { id: string; title: string; owner: string }[];
};

/** What the Scope field offers: every team, every active account, every personal event type (with its host). */
export async function scopeChoices(db: Database): Promise<ScopeChoices> {
  const [teams, people, eventTypes] = await Promise.all([
    db.select({ id: team.id, name: team.name }).from(team).orderBy(asc(team.name)),
    db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(isNull(user.disabledAt))
      .orderBy(asc(user.name)),
    db
      .select({ id: eventType.id, title: eventType.title, owner: user.name })
      .from(eventType)
      .innerJoin(user, eq(user.id, eventType.ownerUserId))
      .where(isNull(eventType.teamId))
      .orderBy(asc(user.name), asc(eventType.title)),
  ]);
  return { teams, people, eventTypes };
}

/** The names the Scope column shows, for the targets of `refs`. */
export async function scopeNames(db: Database, refs: readonly WebhookScopeRef[]): Promise<ScopeNames> {
  const ids = (kind: WebhookScopeRef["kind"]) => [
    ...new Set(refs.flatMap((r) => (r.kind === kind && r.kind !== "organization" ? [r.id] : []))),
  ];
  const [teamIds, personIds, eventTypeIds] = [ids("team"), ids("person"), ids("eventType")];
  const [teams, people, eventTypes] = await Promise.all([
    teamIds.length ? db.select({ id: team.id, name: team.name }).from(team).where(inArray(team.id, teamIds)) : [],
    personIds.length ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, personIds)) : [],
    eventTypeIds.length
      ? db
          .select({ id: eventType.id, name: eventType.title })
          .from(eventType)
          .where(inArray(eventType.id, eventTypeIds))
      : [],
  ]);
  const byId = (rows: { id: string; name: string }[]) => Object.fromEntries(rows.map((r) => [r.id, r.name]));
  return { teams: byId(teams), people: byId(people), eventTypes: byId(eventTypes) };
}

export type NewWebhook = { scope: WebhookScopeRef; url: string; triggers: SubscribableTrigger[]; active: boolean };

/** Makes a webhook of any scope; its signing secret is returned once. `adminId` owns an organization or team webhook. */
export async function createAdminWebhook(
  db: Database,
  cipher: Cipher,
  adminId: string,
  input: NewWebhook,
): Promise<{ id: string; secret: string }> {
  const { scope } = input;
  let made: { id: string; secret: string };
  if (scope.kind === "person") {
    made = await createWebhook(db, cipher, scope.id, { url: input.url, eventTypeId: null, triggers: input.triggers });
  } else if (scope.kind === "eventType") {
    const [et] = await db
      .select({ ownerUserId: eventType.ownerUserId })
      .from(eventType)
      .where(and(eq(eventType.id, scope.id), isNull(eventType.teamId)));
    if (!et) throw new WebhookError("EVENT_TYPE_NOT_FOUND");
    made = await createWebhook(db, cipher, et.ownerUserId, {
      url: input.url,
      eventTypeId: scope.id,
      triggers: input.triggers,
    });
  } else {
    const where = scope.kind === "team" ? eq(webhook.teamId, scope.id) : eq(webhook.instanceWide, true);
    if ((await db.$count(webhook, where)) >= (scope.kind === "team" ? MAX_WEBHOOKS_PER_TEAM : MAX_WEBHOOKS_PER_USER))
      throw new WebhookError("LIMIT_REACHED");
    const id = newId();
    const secret = generateWebhookSecret();
    await db.insert(webhook).values({
      id,
      ownerUserId: adminId,
      teamId: scope.kind === "team" ? scope.id : null,
      instanceWide: scope.kind === "organization",
      url: input.url,
      encryptedSecret: sealSecret(cipher, id, secret),
      triggers: [...input.triggers],
    });
    made = { id, secret };
  }
  if (!input.active)
    await updateIn(
      db,
      scope.kind === "team" ? { kind: "team", teamId: scope.id } : serviceScope(await rowOf(db, made.id)),
      made.id,
      { active: false },
    );
  return made;
}

export async function updateAdminWebhook(db: Database, id: string, patch: WebhookPatch): Promise<void> {
  await updateIn(db, serviceScope(await rowOf(db, id)), id, patch);
}

export async function deleteAdminWebhook(db: Database, id: string): Promise<void> {
  await deleteIn(db, serviceScope(await rowOf(db, id)), id);
}

export async function rollAdminWebhookSecret(db: Database, cipher: Cipher, id: string): Promise<string> {
  return rollSecretIn(db, cipher, serviceScope(await rowOf(db, id)), id);
}

/** Queues a test event (PING) to one webhook, active or not. */
export async function pingAdminWebhook(
  deps: { db: Database; enqueue(deliveryId: string): Promise<void> },
  id: string,
): Promise<void> {
  const row = await rowOf(deps.db, id);
  if (!row.teamId) {
    await emitPing(deps, id, row.ownerUserId);
    return;
  }
  const deliveryId = newId();
  const envelope = buildEnvelope({
    id: deliveryId,
    trigger: "PING",
    createdAt: new Date(),
    payload: { ping: true, webhookId: id },
  });
  await deps.db.insert(webhookDelivery).values({ id: deliveryId, webhookId: id, trigger: "PING", payload: envelope });
  await deps.enqueue(deliveryId);
}

/** Puts a finally failed delivery back in the queue. */
export async function redeliverAdmin(
  deps: { db: Database; enqueue(deliveryId: string): Promise<void> },
  deliveryId: string,
): Promise<void> {
  const [row] = await deps.db
    .select({ teamId: webhook.teamId, ownerUserId: webhook.ownerUserId })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(eq(webhookDelivery.id, deliveryId));
  if (!row) throw new WebhookError("NOT_FOUND");
  await resetDeliveryIn(deps.db, serviceScope(row), deliveryId);
  await deps.enqueue(deliveryId);
}
