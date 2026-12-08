import { and, arrayContains, eq, inArray, or, type SQL } from "drizzle-orm";
import type { Database } from "@/db/client";
import { booking, eventType, webhook, webhookDelivery } from "@/db/schema";
import { findBookingById } from "@/features/bookings/server/service";
import { isAdmin, type TeamActor } from "@/features/teams/server/actor";
import { newId } from "@/lib/ids";
import { logger } from "@/lib/logger";
import { bookingPayloadSchema, buildBookingPayload, buildEnvelope, type BookingPayload, type FormSubmittedPayload, type OooPayload, type WebhookTrigger } from "../payload";
import { stableId } from "./delivery-ids";
import { WebhookError } from "./errors";
import { findIn, personScope } from "./scoped";

export type EmitDeps = {
  db: Database;
  /** Enqueues `webhook.deliver` for one delivery; `db` lets callers enqueue inside their transaction. */
  enqueue(deliveryId: string, db?: unknown): Promise<void>;
  now?: () => number;
};

export type EmitInput = {
  trigger: WebhookTrigger;
  bookingId: string;
  /**
   * Optional idempotency key for the event (e.g. `${bookingId}:created`). When set, delivery ids
   * are derived from it, so a retried producer job does not create duplicate deliveries.
   */
  eventKey?: string;
  /** Extra fields merged into the booking payload after it is built (e.g. `previousLocation`). */
  extra?: Record<string, unknown>;
};

async function previousUid(db: Database, id: string | null): Promise<string | undefined> {
  if (!id) return undefined;
  const [row] = await db.select({ uid: booking.uid }).from(booking).where(eq(booking.id, id));
  return row?.uid;
}

/**
 * What covers an event type: the team ids (its own team, or the template's team for a managed
 * copy) and the event type ids (itself, and the template of a managed copy).
 */
async function coverOf(db: Database, eventTypeId: string): Promise<{ isTeamEventType: boolean; teamIds: string[]; eventTypeIds: string[] }> {
  const [et] = await db.select({ teamId: eventType.teamId, parentId: eventType.parentId }).from(eventType).where(eq(eventType.id, eventTypeId));
  const [parent] = et?.parentId ? await db.select({ teamId: eventType.teamId }).from(eventType).where(eq(eventType.id, et.parentId)) : [];
  return {
    isTeamEventType: Boolean(et?.teamId),
    teamIds: [et?.teamId, parent?.teamId].filter((t): t is string => Boolean(t)),
    eventTypeIds: [eventTypeId, ...(et?.parentId ? [et.parentId] : [])],
  };
}

/** Inserts one delivery per subscription and enqueues each; ids derive from `eventKey` when given. */
export async function queueDeliveries(
  deps: EmitDeps,
  subscriptions: readonly { id: string }[],
  trigger: WebhookTrigger,
  payload: BookingPayload | FormSubmittedPayload | OooPayload,
  eventKey?: string,
): Promise<{ id: string }[]> {
  const createdAt = new Date((deps.now ?? Date.now)());
  const rows = subscriptions.map((sub) => {
    const id = eventKey ? stableId(`${eventKey}:${trigger}:${sub.id}`) : newId();
    return { id, webhookId: sub.id, trigger, payload: buildEnvelope({ id, trigger, createdAt, payload }) };
  });
  await deps.db.insert(webhookDelivery).values(rows).onConflictDoNothing({ target: webhookDelivery.id });
  // Enqueue every row, also ones that already existed: the worker skips delivered ones.
  for (const row of rows) await deps.enqueue(row.id);
  return rows;
}

/**
 * Scope rules (API-001):
 * - Organization-wide webhooks cover every booking.
 * - Person-scope webhooks cover the person's bookings of their own, non-team event types. A
 *   booking of a team event type never reaches the host's person-scope webhooks; it goes to the
 *   team's. A managed copy is the member's own event type, so theirs fire for it as well.
 * - Team webhooks cover bookings of the team's event types and of managed copies whose parent
 *   template belongs to the team.
 * - Event-type webhooks cover bookings of that event type and, for a managed template, of its
 *   copies.
 */
async function bookingSubscriptions(db: Database, organizerId: string, eventTypeId: string, trigger: WebhookTrigger): Promise<{ id: string }[]> {
  const { isTeamEventType, teamIds, eventTypeIds } = await coverOf(db, eventTypeId);
  const scopes: SQL[] = [eq(webhook.instanceWide, true), inArray(webhook.eventTypeId, eventTypeIds)];
  if (!isTeamEventType) scopes.push(and(personScope(), eq(webhook.ownerUserId, organizerId))!);
  if (teamIds.length > 0) scopes.push(inArray(webhook.teamId, teamIds));
  return db
    .select({ id: webhook.id })
    .from(webhook)
    .where(and(eq(webhook.active, true), arrayContains(webhook.triggers, [trigger]), or(...scopes)));
}

/** Where a webhook that covers an event type was made: the whole organization, its team, its owner, or the event type itself. */
export type CoveringScope = "organization" | "team" | "person" | "eventType";
export type CoveringWebhook = { id: string; url: string; triggers: string[]; active: boolean; scope: CoveringScope };

/**
 * The webhooks a booking of this event type reaches (see `bookingSubscriptions`), active or not,
 * with the scope each was made in: what the event type editor's Webhooks section lists.
 */
export async function webhooksCovering(db: Database, eventTypeId: string, organizerId: string): Promise<CoveringWebhook[]> {
  const { isTeamEventType, teamIds, eventTypeIds } = await coverOf(db, eventTypeId);
  const scopes: SQL[] = [eq(webhook.instanceWide, true), inArray(webhook.eventTypeId, eventTypeIds)];
  if (!isTeamEventType) scopes.push(and(personScope(), eq(webhook.ownerUserId, organizerId))!);
  if (teamIds.length > 0) scopes.push(inArray(webhook.teamId, teamIds));
  const rows = await db
    .select({ id: webhook.id, url: webhook.url, triggers: webhook.triggers, active: webhook.active, instanceWide: webhook.instanceWide, teamId: webhook.teamId, eventTypeId: webhook.eventTypeId })
    .from(webhook)
    .where(or(...scopes))
    .orderBy(webhook.createdAt);
  return rows.map((row) => ({
    id: row.id,
    url: row.url,
    triggers: row.triggers,
    active: row.active,
    scope: row.instanceWide ? "organization" : row.teamId ? "team" : row.eventTypeId ? "eventType" : "person",
  }));
}

/**
 * Fans a booking event out to the matching active subscriptions (see `bookingSubscriptions`).
 * Inserts one `webhook_delivery` per subscription with the built payload and enqueues a job for
 * each. Returns the count.
 */
export async function emitWebhooks(deps: EmitDeps, input: EmitInput): Promise<number> {
  if (input.trigger === "PING") throw new Error("Use emitPing for PING deliveries");
  const details = await findBookingById(deps.db, input.bookingId);
  if (!details) {
    logger.warn("webhook.emit_missing_booking", { bookingId: input.bookingId, trigger: input.trigger });
    return 0;
  }
  const subscriptions = await bookingSubscriptions(deps.db, details.booking.organizerId, details.booking.eventTypeId, input.trigger);
  if (subscriptions.length === 0) return 0;

  const built = buildBookingPayload(details, { rescheduledFromUid: await previousUid(deps.db, details.booking.rescheduledFromId) });
  const payload = input.extra ? bookingPayloadSchema.parse({ booking: { ...built.booking, ...input.extra } }) : built;
  const rows = await queueDeliveries(deps, subscriptions, input.trigger, payload, input.eventKey);
  logger.info("webhook.emitted", { bookingId: input.bookingId, trigger: input.trigger, count: rows.length });
  return rows.length;
}

async function sendPing(deps: EmitDeps, webhookId: string): Promise<string> {
  const id = newId();
  const envelope = buildEnvelope({ id, trigger: "PING", createdAt: new Date((deps.now ?? Date.now)()), payload: { ping: true, webhookId } });
  await deps.db.insert(webhookDelivery).values({ id, webhookId, trigger: "PING", payload: envelope });
  await deps.enqueue(id);
  return id;
}

/** Sends a PING to one of a person's own subscriptions (even an inactive one), without an access check. */
export async function emitPing(deps: EmitDeps, webhookId: string, ownerId: string): Promise<string> {
  const hook = await findIn(deps.db, { kind: "user", userId: ownerId }, webhookId);
  if (!hook) throw new WebhookError("NOT_FOUND");
  return sendPing(deps, webhookId);
}

/** Test ping for any webhook (even an inactive one); admins only, never through an app. Returns the delivery id. */
export async function adminPingWebhook(deps: EmitDeps, actor: TeamActor, webhookId: string): Promise<string> {
  if (!isAdmin(actor)) throw new WebhookError("FORBIDDEN");
  const hook = await findIn(deps.db, { kind: "all" }, webhookId);
  if (!hook) throw new WebhookError("NOT_FOUND");
  return sendPing(deps, webhookId);
}
