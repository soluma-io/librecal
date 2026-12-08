import { and, asc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { booking, eventType, membership, payment, routingForm, user, webhook, workflow } from "@/db/schema";
import { BookingFailure, type BookingDetails, cancelBySystem, listFutureActiveBookingIds, lockHost } from "@/features/bookings/server/service";
import { closeUnpaidCheckout, decideRefund, decideRefundIn, PAID_STATES, paymentForBooking, type TxEnqueue } from "@/features/payments/server/service";
import { keepRefundNotices } from "@/features/payments/server/refund-notice";
import type { Cipher } from "@/lib/crypto/encryption";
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
 * 1. Each cancellation, in its own transaction, decides the refund of a paid booking and queues it
 *    (`payment.refund`, retried by the worker), or queues closing an unpaid booking's checkout. A
 *    deletion that stops part-way leaves nothing cancelled without its refund.
 * 2. Bookings of the host cancelled or declined earlier whose booking job had not decided the
 *    refund yet (that job finds the booking gone once the account is deleted) get it decided too.
 *    `decideRefund` is idempotent and never lowers a refund already decided.
 * 3. Open checkouts are closed now, before the account goes, the way the hold's end does it: a
 *    payment that just went through is refunded. When the provider can't be reached the deletion
 *    goes on and the close queued in step 1 retries. With payments switched off there is nothing
 *    to close with: the checkout stays payable until Stripe expires it, and a payment made then is
 *    refunded when Stripe's webhook (retried for days) or the queued close reaches a configured
 *    server, because the payment row stays. Each open checkout's payment keeps the booker's
 *    refund notice (sealed in the final transaction, under the payment rows' lock), so a payment that
 *    comes in after the booking is gone is still followed by an email; one that comes in before
 *    is emailed from the booking itself.
 *    A queued close that gives up lands in `payment.expire.dead` and in the audit log.
 * Deletion waits for 1–3 (the decisions, the queue and the provider's answer), not for the refunds
 * to reach the provider.
 */
const CLEANUP_CONCURRENCY = 4;

const UNPAID_STATES = ["pending", "expired", "failed"] as const;

export type DeletionPayments = {
  /** Enqueues inside the cancelling transaction. */
  enqueue: TxEnqueue;
  /** Closes an open checkout now, as `payment.expire` does; null when payments are switched off. */
  closeCheckout: ((paymentId: string) => Promise<void>) | null;
  /** Seals the refund notice kept on an open checkout's payment; null when the key can't be read. */
  cipher?: Cipher | null;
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
      onCommit: async (tx, row) => {
        // Paid: the full refund commits with the cancellation. Unpaid: its checkout is closed even
        // if this process stops before the inline close below.
        const [paid] = await tx
          .select({ id: payment.id })
          .from(payment)
          .where(and(eq(payment.bookingId, row.id), inArray(payment.status, [...PAID_STATES])))
          .limit(1);
        if (paid) await decideRefundIn(tx, options.payments.enqueue, row.id, now);
        else await closeUnpaidCheckout(tx, options.payments.enqueue, row.id);
      },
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

/** Step 2: decides (once) and queues the refund of each cancelled or declined paid booking of the host not fully refunded. */
async function decideRefunds(db: Database, userId: string, now: number, enqueue: TxEnqueue): Promise<void> {
  const rows = await db
    .selectDistinct({ id: booking.id })
    .from(booking)
    .innerJoin(payment, eq(payment.bookingId, booking.id))
    .where(
      and(
        eq(booking.organizerId, userId),
        inArray(booking.status, ["cancelled", "rejected"]),
        inArray(payment.status, ["paid", "partially_refunded"]),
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
    // Payment rows first, then the bookings (through the cascade): the order a webhook's
    // confirmPaid takes them in, so the two can't deadlock.
    const hostBookings = tx.select({ id: booking.id }).from(booking).where(eq(booking.organizerId, userId));
    const locked = await tx
      .select({ id: payment.id, bookingId: payment.bookingId, status: payment.status })
      .from(payment)
      .where(inArray(payment.bookingId, hostBookings))
      .for("update");
    // Every payment not paid (a checkout still open while payments are off or Stripe is unreachable,
    // a booking cancelled earlier whose close hasn't run, or one just closed) keeps its booker's refund notice: the booking goes now, and a payment that
    // still comes in finds the email here. Sealed under the payment rows' lock, before the cascade.
    if (options.payments.cipher) await keepRefundNotices(tx, options.payments.cipher, locked.filter((p) => (UNPAID_STATES as readonly string[]).includes(p.status)));
    await keepTeamResources(tx, userId);
    await tx.delete(membership).where(eq(membership.userId, userId));
    await tx.delete(user).where(eq(user.id, userId));
  });
  return { cancelled: cancelled.length, notify };
}
