import { and, asc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { eventType, membership, routingForm, user, webhook, workflow } from "@/db/schema";
import { BookingFailure, type BookingDetails, cancelBySystem, listFutureActiveBookingIds, lockHost } from "@/features/bookings/server/service";
import { errorSummary, logger } from "@/lib/logger";

export const DELETION_REASON = "The host deleted their account.";

/**
 * Deletes an account (ADM-006): cancels the user's upcoming bookings first so attendees can be
 * notified, then hard-deletes the user. Sessions, OAuth accounts, schedules, event types,
 * bookings and attendee records cascade with it; integrations (M2) will cascade too.
 * Returns the cancelled bookings so the caller can email attendees.
 *
 * External events are removed inline (a few at a time), because the credentials needed to do so
 * are deleted with the user; a queued job would find them gone. Failures are logged and don't
 * block the deletion — the user asked for their data to go.
 */
const CLEANUP_CONCURRENCY = 4;

async function cancelOne(db: Database, bookingId: string, now: number, cleanupExternal?: (bookingId: string) => Promise<unknown>) {
  let details: BookingDetails;
  try {
    details = await cancelBySystem(db, { bookingId, reason: DELETION_REASON, now });
  } catch (error) {
    // Cancelled concurrently or just ended: nothing to notify, keep deleting.
    if (error instanceof BookingFailure) return null;
    throw error;
  }
  try {
    await cleanupExternal?.(bookingId);
  } catch (error) {
    logger.warn("account.external_cleanup_failed", { bookingId, ...errorSummary(error) });
  }
  return details;
}

/**
 * Team resources record who created them in `owner_user_id`, which cascades on delete. What the
 * person made for a team (event types, workflows, routing forms, webhooks) or for the whole server
 * (instance-wide webhooks) is recorded against another account first, an active admin when there
 * is one, so it stays. Nothing changes hands inside the team: no one is promoted.
 */
async function keepTeamResources(tx: Tx, userId: string): Promise<void> {
  const [heir] = await tx
    .select({ id: user.id })
    .from(user)
    .where(ne(user.id, userId))
    .orderBy(asc(sql`case when ${user.role} = 'admin' and ${user.disabledAt} is null then 0 else 1 end`), asc(user.createdAt))
    .limit(1);
  if (!heir) return;
  const to = { ownerUserId: heir.id };
  const teamTypes = tx.select({ id: eventType.id }).from(eventType).where(isNotNull(eventType.teamId));
  const teamForms = tx.select({ id: routingForm.id }).from(routingForm).where(isNotNull(routingForm.teamId));
  await tx.update(eventType).set(to).where(and(eq(eventType.ownerUserId, userId), isNotNull(eventType.teamId)));
  await tx.update(routingForm).set(to).where(and(eq(routingForm.ownerUserId, userId), isNotNull(routingForm.teamId)));
  await tx
    .update(workflow)
    .set(to)
    .where(and(eq(workflow.ownerUserId, userId), or(isNotNull(workflow.teamId), inArray(workflow.routingFormId, teamForms))));
  await tx
    .update(webhook)
    .set(to)
    .where(and(eq(webhook.ownerUserId, userId), or(isNotNull(webhook.teamId), eq(webhook.instanceWide, true), inArray(webhook.eventTypeId, teamTypes))));
  // Personal workflows on a team's event types are left to the cascade: they go with the person.
}

export async function deleteAccount(
  db: Database,
  userId: string,
  now: number,
  cleanupExternal?: (bookingId: string) => Promise<unknown>,
): Promise<BookingDetails[]> {
  // Disable first: the public page and booking endpoints stop accepting new bookings, so no
  // booking can slip in between the cancellation pass and the delete.
  await db.update(user).set({ disabledAt: new Date(now) }).where(eq(user.id, userId));
  // Wait out bookings already inside their transaction; later ones see disabledAt and fail.
  await db.transaction((tx) => lockHost(tx, userId));
  const ids = await listFutureActiveBookingIds(db, userId, now);
  const cancelled: BookingDetails[] = [];
  for (let i = 0; i < ids.length; i += CLEANUP_CONCURRENCY) {
    const batch = await Promise.all(ids.slice(i, i + CLEANUP_CONCURRENCY).map((id) => cancelOne(db, id, now, cleanupExternal)));
    cancelled.push(...batch.filter((d): d is BookingDetails => d !== null));
  }
  await db.transaction(async (tx) => {
    await keepTeamResources(tx, userId);
    await tx.delete(membership).where(eq(membership.userId, userId));
    await tx.delete(user).where(eq(user.id, userId));
  });
  return cancelled;
}
