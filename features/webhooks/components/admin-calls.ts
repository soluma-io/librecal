import "server-only";
import { asc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { eventType, team, user, webhook, webhookDelivery } from "@/db/schema";
import { isAdmin, type TeamActor } from "@/features/teams/server/actor";
import type { Cipher } from "@/lib/crypto/encryption";
import { newId } from "@/lib/ids";
import type { DeliveryFacts } from "../overview";
import { buildEnvelope } from "../payload";
import { emitPing, type EmitDeps } from "../server/emit";
import { HEALTH_WINDOW } from "../server/overview";
import {
  deleteIn,
  generateWebhookSecret,
  listDeliveriesIn,
  resetDeliveryIn,
  rollSecretIn,
  sealSecret,
  type WebhookScope,
} from "../server/scoped";
import { MAX_WEBHOOKS_PER_USER, WebhookError } from "../server/service";
import { MAX_WEBHOOKS_PER_TEAM } from "../server/team-service";
import { matchesFilter, type WebhookFilter, type WebhookScopeInfo, type WebhookTarget } from "./webhook-scope";

/**
 * Every server call of Administration > Integrations > Webhooks, in one place, under the names and
 * shapes of the webhook services' admin API (`adminWebhookOverview`, `adminGetWebhook`, ...). Until
 * those services take a webhook's scope themselves, this module does it on top of the per-owner
 * and per-team ones; then each export here becomes a re-export.
 */

export type { WebhookFilter, WebhookScopeInfo, WebhookScopeKind, WebhookTarget } from "./webhook-scope";

/** One list row. */
export type WebhookSummary = {
  id: string;
  url: string;
  eventTypeId: string | null;
  eventTypeTitle: string | null;
  triggers: string[];
  active: boolean;
  payloadVersion: number;
  hasHeaders: boolean;
  payloadTemplate: string | null;
  createdAt: Date;
  scope: WebhookScopeInfo;
};
export type AdminWebhook = WebhookSummary & { headerNames: string[] };
export type DeliverySummary = Awaited<ReturnType<typeof listDeliveriesIn>>[number];
/** What the list needs of the overview: the rows and each row's latest deliveries. */
export type WebhookOverview = { webhooks: WebhookSummary[]; latestByWebhook: Record<string, DeliveryFacts[]> };
export type WebhookScopeChoices = {
  teams: { id: string; name: string }[];
  people: { id: string; name: string; email: string }[];
  eventTypes: { id: string; title: string; teamId: string | null; teamName: string | null; ownerName: string }[];
};
export type AdminWebhookInput = {
  url: string;
  triggers: string[];
  scope: WebhookTarget;
  active?: boolean;
  headers?: Record<string, string> | null;
  payloadTemplate?: string | null;
};

/** An actor that is not an admin (or an admin through an app). */
export class ForbiddenError extends Error {
  constructor() {
    super("FORBIDDEN");
    this.name = "ForbiddenError";
  }
}
function mustBeAdmin(actor: TeamActor) {
  if (!isAdmin(actor)) throw new ForbiddenError();
}

const columns = {
  id: webhook.id,
  url: webhook.url,
  eventTypeId: webhook.eventTypeId,
  triggers: webhook.triggers,
  active: webhook.active,
  payloadVersion: webhook.payloadVersion,
  hasHeaders: isNotNull(webhook.customHeadersSealed).mapWith(Boolean),
  payloadTemplate: webhook.payloadTemplate,
  createdAt: webhook.createdAt,
  instanceWide: webhook.instanceWide,
  teamId: webhook.teamId,
  ownerUserId: webhook.ownerUserId,
};
type Row = Omit<WebhookSummary, "eventTypeTitle" | "scope"> & {
  instanceWide: boolean;
  teamId: string | null;
  ownerUserId: string;
};

/** The rows with their scopes named: team names, people's names, event type titles. */
async function summaries(db: Database, rows: Row[]): Promise<WebhookSummary[]> {
  const ids = (pick: (r: Row) => string | null) => [...new Set(rows.map(pick).filter((x): x is string => !!x))];
  const teamIds = ids((r) => (r.instanceWide ? null : r.teamId));
  const personIds = ids((r) => (r.instanceWide || r.teamId || r.eventTypeId ? null : r.ownerUserId));
  const eventTypeIds = ids((r) => r.eventTypeId);
  const [teams, people, eventTypes] = await Promise.all([
    teamIds.length ? db.select({ id: team.id, name: team.name }).from(team).where(inArray(team.id, teamIds)) : [],
    personIds.length ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, personIds)) : [],
    eventTypeIds.length
      ? db
          .select({ id: eventType.id, title: eventType.title, teamId: eventType.teamId })
          .from(eventType)
          .where(inArray(eventType.id, eventTypeIds))
      : [],
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const personName = new Map(people.map((p) => [p.id, p.name]));
  const eventTypeOf = new Map(eventTypes.map((e) => [e.id, e]));
  return rows.map(({ instanceWide, teamId, ownerUserId, ...r }) => {
    const et = r.eventTypeId ? eventTypeOf.get(r.eventTypeId) : undefined;
    const scope: WebhookScopeInfo = instanceWide
      ? { kind: "organization" }
      : teamId
        ? { kind: "team", teamId, teamName: teamName.get(teamId) ?? teamId }
        : r.eventTypeId
          ? {
              kind: "eventType",
              eventTypeId: r.eventTypeId,
              title: et?.title ?? r.eventTypeId,
              teamId: et?.teamId ?? null,
            }
          : { kind: "person", userId: ownerUserId, name: personName.get(ownerUserId) ?? ownerUserId };
    return { ...r, eventTypeTitle: et?.title ?? null, scope };
  });
}

/** The per-owner / per-team scope the existing services take for a row. */
const serviceScope = (r: { teamId: string | null; ownerUserId: string }): WebhookScope =>
  r.teamId ? { kind: "team", teamId: r.teamId } : { kind: "user", userId: r.ownerUserId };

async function rowOf(db: Database, id: string): Promise<Row> {
  const [row] = await db.select(columns).from(webhook).where(eq(webhook.id, id));
  if (!row) throw new WebhookError("NOT_FOUND");
  return row;
}

/** Each webhook's latest deliveries, newest first (for its status and last delivery). */
async function latestPerWebhook(db: Database, ids: readonly string[]): Promise<Record<string, DeliveryFacts[]>> {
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

/** The list: every webhook under `filter` (null: all), oldest first, with each one's latest deliveries. */
export async function adminWebhookOverview(
  db: Database,
  actor: TeamActor,
  filter: WebhookFilter | null,
  _now: number,
): Promise<WebhookOverview> {
  mustBeAdmin(actor);
  const rows = await db.select(columns).from(webhook).orderBy(asc(webhook.createdAt), asc(webhook.id));
  const webhooks = (await summaries(db, rows)).filter((w) => matchesFilter(w.scope, filter));
  return {
    webhooks,
    latestByWebhook: await latestPerWebhook(
      db,
      webhooks.map((w) => w.id),
    ),
  };
}

/** One webhook for its page; null when the id is unknown. */
export async function adminGetWebhook(
  db: Database,
  _cipher: Cipher,
  actor: TeamActor,
  id: string,
): Promise<AdminWebhook | null> {
  mustBeAdmin(actor);
  const [row] = await db.select(columns).from(webhook).where(eq(webhook.id, id));
  if (!row) return null;
  const [summary] = await summaries(db, [row]);
  return { ...summary!, headerNames: [] };
}

/** The delivery log of one webhook, newest first (default 20, at most 100). */
export async function adminListDeliveries(
  db: Database,
  actor: TeamActor,
  webhookId: string,
  limit = 20,
): Promise<DeliverySummary[]> {
  mustBeAdmin(actor);
  return listDeliveriesIn(db, serviceScope(await rowOf(db, webhookId)), webhookId, limit);
}

/** What the Scope field offers: every team, every active person, every event type (with its team). */
export async function webhookScopeChoices(db: Database, actor: TeamActor): Promise<WebhookScopeChoices> {
  mustBeAdmin(actor);
  const [teams, people, eventTypes] = await Promise.all([
    db.select({ id: team.id, name: team.name }).from(team).orderBy(asc(team.name)),
    db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(isNull(user.disabledAt))
      .orderBy(asc(user.name)),
    db
      .select({
        id: eventType.id,
        title: eventType.title,
        teamId: eventType.teamId,
        teamName: team.name,
        ownerName: user.name,
      })
      .from(eventType)
      .innerJoin(user, eq(user.id, eventType.ownerUserId))
      .leftJoin(team, eq(team.id, eventType.teamId))
      .orderBy(asc(eventType.title)),
  ]);
  return { teams, people, eventTypes };
}

/** The scope columns of a target: an event type's or a person's webhook is owned by them, the rest by the admin. */
async function scopeColumns(db: Database, actorId: string, scope: WebhookTarget) {
  const none = { instanceWide: false, teamId: null, eventTypeId: null };
  switch (scope.kind) {
    case "organization":
      return { ...none, instanceWide: true, ownerUserId: actorId };
    case "team":
      if (!(await db.$count(team, eq(team.id, scope.teamId)))) throw new WebhookError("NOT_FOUND");
      return { ...none, teamId: scope.teamId, ownerUserId: actorId };
    case "person":
      if (!(await db.$count(user, eq(user.id, scope.userId)))) throw new WebhookError("NOT_FOUND");
      return { ...none, ownerUserId: scope.userId };
    case "eventType": {
      const [et] = await db
        .select({ ownerUserId: eventType.ownerUserId })
        .from(eventType)
        .where(eq(eventType.id, scope.eventTypeId));
      if (!et) throw new WebhookError("EVENT_TYPE_NOT_FOUND");
      return { ...none, eventTypeId: scope.eventTypeId, ownerUserId: et.ownerUserId };
    }
  }
}

export async function adminCreateWebhook(
  db: Database,
  cipher: Cipher,
  actor: TeamActor,
  input: AdminWebhookInput,
): Promise<{ id: string; secret: string }> {
  mustBeAdmin(actor);
  const scope = await scopeColumns(db, actor.id, input.scope);
  const same = scope.instanceWide
    ? eq(webhook.instanceWide, true)
    : scope.teamId
      ? eq(webhook.teamId, scope.teamId)
      : eq(webhook.ownerUserId, scope.ownerUserId);
  if ((await db.$count(webhook, same)) >= (scope.teamId ? MAX_WEBHOOKS_PER_TEAM : MAX_WEBHOOKS_PER_USER))
    throw new WebhookError("LIMIT_REACHED");
  const id = newId();
  const secret = generateWebhookSecret();
  await db.insert(webhook).values({
    id,
    ...scope,
    url: input.url,
    encryptedSecret: sealSecret(cipher, id, secret),
    triggers: [...input.triggers],
    active: input.active ?? true,
  });
  return { id, secret };
}

/** Only the keys sent change. */
export async function adminUpdateWebhook(
  db: Database,
  _cipher: Cipher,
  actor: TeamActor,
  id: string,
  patch: Partial<AdminWebhookInput>,
): Promise<void> {
  mustBeAdmin(actor);
  await rowOf(db, id);
  await db
    .update(webhook)
    .set({
      ...(patch.scope ? await scopeColumns(db, actor.id, patch.scope) : {}),
      ...(patch.url !== undefined ? { url: patch.url } : {}),
      ...(patch.triggers !== undefined ? { triggers: [...patch.triggers] } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      updatedAt: new Date(),
    })
    .where(eq(webhook.id, id));
}

export async function adminDeleteWebhook(db: Database, actor: TeamActor, id: string): Promise<void> {
  mustBeAdmin(actor);
  await deleteIn(db, serviceScope(await rowOf(db, id)), id);
}

/** The new secret, shown once. */
export async function adminRollWebhookSecret(
  db: Database,
  cipher: Cipher,
  actor: TeamActor,
  id: string,
): Promise<string> {
  mustBeAdmin(actor);
  return rollSecretIn(db, cipher, serviceScope(await rowOf(db, id)), id);
}

/** Failed deliveries only. */
export async function adminRedeliver(
  deps: { db: Database; enqueue(deliveryId: string): Promise<void> },
  actor: TeamActor,
  deliveryId: string,
): Promise<void> {
  mustBeAdmin(actor);
  const [row] = await deps.db
    .select({ teamId: webhook.teamId, ownerUserId: webhook.ownerUserId })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(eq(webhookDelivery.id, deliveryId));
  if (!row) throw new WebhookError("NOT_FOUND");
  await resetDeliveryIn(deps.db, serviceScope(row), deliveryId);
  await deps.enqueue(deliveryId);
}

/** Queues a test event (PING) to one webhook, active or not; the delivery id. */
export async function adminPingWebhook(deps: EmitDeps, actor: TeamActor, webhookId: string): Promise<string> {
  mustBeAdmin(actor);
  const row = await rowOf(deps.db, webhookId);
  if (!row.teamId) return emitPing(deps, webhookId, row.ownerUserId);
  const deliveryId = newId();
  const envelope = buildEnvelope({
    id: deliveryId,
    trigger: "PING",
    createdAt: new Date(),
    payload: { ping: true, webhookId },
  });
  await deps.db.insert(webhookDelivery).values({ id: deliveryId, webhookId, trigger: "PING", payload: envelope });
  await deps.enqueue(deliveryId);
  return deliveryId;
}
