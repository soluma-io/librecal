import { and, asc, eq, gte, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { booking, eventType, membership, payment, routingForm, user, webhook, workflow } from "@/db/schema";
import { BookingFailure, type BookingDetails, cancelBySystem, listFutureActiveBookingIds, lockHost } from "@/features/bookings/server/service";
import { closeUnpaidCheckout, decideRefund, paymentForBooking, type TxEnqueue } from "@/features/payments/server/service";
import { errorSummary, logger } from "@/lib/logger";

export const DELETION_REASON = "The host deleted their account.";

/**
 * Deletes an account (ADM-006): cancels the user's upcoming bookings first so attendees can be
 * notified, then hard-deletes the user. Sessions, OAuth accounts, schedules, event types,
 * bookings and attendee records cascade with it; integrations (M2) will cascade too.
 * Returns how many bookings it cancelled and those whose attendees are to be emailed.
 *
 * External events are removed inline (a few at a time), because the credentials needed to do so
 * are deleted with the user; a queued job would find them gone. Failures are logged and don't
 * block the deletion — the user asked for their data to go.
 *
 * Money (PAY-003/004): the deletion cancels as the host, so every paid booking it cancels is
 * refunded in full. Payment rows outlive the account (`payment.booking_id` is set to null), so the
 * refund jobs, the expiry job and the provider's webhooks still resolve afterwards.
 * 1. Each cancellation queues closing its open checkout in the same transaction (the backstop).
 * 2. The refunds are decided and queued (`payment.refund`, retried by the worker). That covers the
 *    bookings cancelled here and recent cancellations whose booking job had not run yet: that job
 *    finds the booking gone once the account is deleted.
 * 3. Open checkouts are closed now, before the account goes, the way the hold's end does it: a
 *    payment that just went through is refunded. When the provider can't be reached (or payments
 *    are switched off) the deletion goes on; the queued close finishes it, and anything still paid
 *    there is refunded because the payment row stays.
 * Deletion waits for 1–3 (the decisions, the queue and the provider's answer), not for the refunds
 * to reach the provider.
 */
const CLEANUP_CONCURRENCY = 4;

/** Booking jobs normally run within seconds; a day covers a worker that was down for a while. */
const RECENT_CANCELLATION_MS = 24 * 60 * 60 * 1000;

const PAID_STATES = ["paid", "partially_refunded", "refunded"] as const;
const UNPAID_STATES = ["pending", "expired", "failed"] as const;

export type DeletionPayments = {
  /** Enqueues inside the cancelling transaction. */
  enqueue: TxEnqueue;
  /** Closes an open checkout now, as `payment.expire` does; null when payments are switched off. */
  closeCheckout: ((paymentId: string) => Promise<void>) | null;
};

export type DeleteAccountOptions = {
  payments: DeletionPayments;
  cleanupExternal?: (bookingId: string) => Promise<unknown>;
};

async function cancelOne(db: Database, bookingId: string, now: number, options: DeleteAccountOptions) {
  let details: BookingDetails;
  try {
    details = await cancelBySystem(db, {
      bookingId,
      reason: DELETION_REASON,
      now,
      // Unpaid: close its checkout even if this process stops before the inline close below.
      onCommit: async (tx, row) => void (await closeUnpaidCheckout(tx, options.payments.enqueue, row.id)),
    });
  } catch (error) {
    // Cancelled concurrently or just ended: nothing to notify, keep deleting.
    if (error instanceof BookingFailure) return null;
    throw error;
  }
  try {
    await options.cleanupExternal?.(bookingId);
  } catch (error) {
    logger.warn("account.external_cleanup_failed", { bookingId, ...errorSummary(error) });
  }
  return details;
}

/** Step 2: decides (once) and queues the refund of each paid booking of the host that was cancelled recently. */
async function decideRefunds(db: Database, userId: string, now: number, enqueue: TxEnqueue): Promise<void> {
  const since = new Date(now - RECENT_CANCELLATION_MS);
  const rows = await db
    .selectDistinct({ id: booking.id })
    .from(booking)
    .innerJoin(payment, eq(payment.bookingId, booking.id))
    .where(
      and(
        eq(booking.organizerId, userId),
        inArray(booking.status, ["cancelled", "rejected"]),
        inArray(payment.status, [...PAID_STATES]),
        or(gte(booking.cancelledAt, since), gte(booking.decidedAt, since)),
      ),
    );
  for (const { id } of rows) await decideRefund(db, enqueue, id, now);
}

/** Step 3: closes every checkout still open on the host's bookings. */
async function closeCheckouts(db: Database, userId: string, closeCheckout: DeletionPayments["closeCheckout"]): Promise<void> {
  const open = await db
    .select({ id: payment.id })
    .from(payment)
    .innerJoin(booking, eq(booking.id, payment.bookingId))
    .where(and(eq(booking.organizerId, userId), eq(payment.status, "pending")));
  if (!open.length) return;
  if (!closeCheckout) {
    logger.warn("account.checkouts_left_to_job", { open: open.length, reason: "payments_off" });
    return;
  }
  for (let i = 0; i < open.length; i += CLEANUP_CONCURRENCY) {
    await Promise.all(
      open.slice(i, i + CLEANUP_CONCURRENCY).map(async ({ id }) => {
        try {
          await closeCheckout(id);
        } catch (error) {
          // The close queued with the cancellation retries; a late payment is refunded then.
          logger.warn("account.checkout_close_failed", { paymentId: id, ...errorSummary(error) });
        }
      }),
    );
  }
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
  options: DeleteAccountOptions,
): Promise<{ cancelled: number; notify: BookingDetails[] }> {
  // Disable first: the public page and booking endpoints stop accepting new bookings, so no
  // booking can slip in between the cancellation pass and the delete.
  await db.update(user).set({ disabledAt: new Date(now) }).where(eq(user.id, userId));
  // Wait out bookings already inside their transaction; later ones see disabledAt and fail.
  await db.transaction((tx) => lockHost(tx, userId));
  const ids = await listFutureActiveBookingIds(db, userId, now);
  const cancelled: BookingDetails[] = [];
  for (let i = 0; i < ids.length; i += CLEANUP_CONCURRENCY) {
    const batch = await Promise.all(ids.slice(i, i + CLEANUP_CONCURRENCY).map((id) => cancelOne(db, id, now, options)));
    cancelled.push(...batch.filter((d): d is BookingDetails => d !== null));
  }
  await decideRefunds(db, userId, now, options.payments.enqueue);
  await closeCheckouts(db, userId, options.payments.closeCheckout);
  // The emails say what was paid and what goes back, so they read the payment as it is now. A
  // booking that was never paid was never confirmed to anyone: nobody is emailed about it.
  const notify: BookingDetails[] = [];
  for (const details of cancelled) {
    // As the booking job does: what the payment was when the booking was cancelled decides.
    if (details.payment && (UNPAID_STATES as readonly string[]).includes(details.payment.status)) continue;
    notify.push(details.payment ? { ...details, payment: await paymentForBooking(db, details.booking.id) } : details);
  }
  await db.transaction(async (tx) => {
    await keepTeamResources(tx, userId);
    await tx.delete(membership).where(eq(membership.userId, userId));
    await tx.delete(user).where(eq(user.id, userId));
  });
  return { cancelled: cancelled.length, notify };
}
