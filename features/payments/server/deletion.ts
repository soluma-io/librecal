import { and, asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { booking, payment } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { stableJobId } from "@/lib/jobs/job-id";
import { errorSummary, logger } from "@/lib/logger";
import { keepRefundNotices, queueDecidedRefundNotice } from "./refund-notice";
import { decideRefundIn, PAID_STATES, type RefundDecision, type TxEnqueue } from "./service";

/**
 * Bookings deleted with what they belong to (PAY-003/004): an account, an event type, a managed
 * copy taken from a member, a team. The payment rows outlive them (`payment.booking_id` is set to
 * null), so refunds, the expiry job and the provider's webhooks still resolve afterwards. What has
 * to happen while the bookings still exist happens here, in the deleting transaction:
 * - a cancelled or declined paid booking whose own job had not decided the refund yet (that job
 *   finds the booking gone) gets it decided, by its policy, and its booker is emailed;
 * - every open checkout gets a close queued, and every payment not paid keeps the booker's refund
 *   notice, so a payment that still comes in is refunded and followed by an email;
 * - a paid booking that took place stays paid: nothing goes back.
 * After the commit the open checkouts are closed at once where the provider can be reached
 * (`closeAfterDelete`); the booking is gone by then, so a payment found then is refunded in full.
 */

/** What a deletion needs to settle the money of the bookings it removes. */
export type DeletionPayments = {
  /** Enqueues inside the deleting transaction. */
  enqueue: TxEnqueue;
  /** Closes an open checkout now, as `payment.expire` does; null when payments are switched off. */
  closeCheckout: ((paymentId: string) => Promise<void>) | null;
  /** Seals the refund notice kept on an open checkout's payment; null when the key can't be read. */
  cipher?: Cipher | null;
};

const UNPAID_STATES: readonly string[] = ["pending", "expired", "failed"];
const CLOSE_CONCURRENCY = 4;

/**
 * The deletion's payment dependencies, resolved once and only when there is money to settle. Without
 * `given`, the web process's own (`deletionPayments`), so no caller can delete bookings without them.
 */
export function deletionPaymentsFor(db: Database, given?: DeletionPayments): () => Promise<DeletionPayments> {
  let resolved: Promise<DeletionPayments> | undefined;
  return () => (resolved ??= given ? Promise.resolve(given) : import("./runtime").then((m) => m.deletionPayments(db)));
}

/**
 * Decides the refund of a cancelled or declined paid booking (`decideRefundIn`, idempotent) and,
 * when this call is the one that decides it, queues the booker's email in the same transaction:
 * the booking's own job decides before it emails, so a refund not decided yet was not told either.
 */
export async function decideRefundAndTell(
  tx: Tx,
  payments: Pick<DeletionPayments, "enqueue" | "cipher">,
  bookingId: string,
  now: number,
): Promise<RefundDecision> {
  const [before] = await tx
    .select({ id: payment.id, refundedAmount: payment.refundedAmount })
    .from(payment)
    .where(and(eq(payment.bookingId, bookingId), inArray(payment.status, [...PAID_STATES])))
    .orderBy(desc(payment.createdAt))
    .limit(1)
    .for("update");
  if (!before) return null;
  const decision = await decideRefundIn(tx, payments.enqueue, bookingId, now);
  if (!decision || decision.refunded <= before.refundedAmount) return decision;
  if (!payments.cipher) {
    logger.warn("payment.refund_notice_missing", { paymentId: before.id, reason: "key_unreadable" });
    return decision;
  }
  await queueDecidedRefundNotice(tx, { cipher: payments.cipher, enqueue: payments.enqueue }, before.id, bookingId, decision);
  return decision;
}

/** The open checkouts a deletion left, to close once it has committed. */
export type Settled = { open: string[]; closeCheckout: DeletionPayments["closeCheckout"] };

export const NOTHING_SETTLED: Settled = { open: [], closeCheckout: null };

/**
 * Settles the payments of the bookings matching `doomed` (a condition on `booking`), inside the
 * transaction that deletes them and right before the delete. The payment rows are locked first,
 * then their bookings: the order `confirmPaid` takes them in. With the bookings locked, a decline
 * or cancellation in flight has either committed (and is settled here) or waits for the delete.
 * A paid request its host never confirmed (its time passed) never took place: it is declined, so
 * it is refunded in full and the booker told, as a declined request is.
 */
export async function settleBeforeDelete(tx: Tx, payments: () => Promise<DeletionPayments>, doomed: SQL, now: number): Promise<Settled> {
  const doomedIds = tx.select({ id: booking.id }).from(booking).where(doomed);
  const locked = await tx
    .select({ id: payment.id, bookingId: payment.bookingId, status: payment.status })
    .from(payment)
    .where(inArray(payment.bookingId, doomedIds))
    .orderBy(asc(payment.id))
    .for("update");
  if (!locked.length) return NOTHING_SETTLED;
  const bookings = await tx
    .select({ id: booking.id, status: booking.status })
    .from(booking)
    .where(inArray(booking.id, [...new Set(locked.map((p) => p.bookingId!))]))
    .orderBy(asc(booking.id))
    .for("update");
  const deps = await payments();
  const open = locked.filter((p) => p.status === "pending");
  // Its own id: an earlier close (the booker's cancellation) may have run and given up already.
  for (const p of open) await deps.enqueue(tx, "paymentExpire", { paymentId: p.id }, { id: stableJobId(`payment-close-deleted:${p.id}`) });
  const paid = new Set(locked.filter((p) => p.status === "paid" || p.status === "partially_refunded").map((p) => p.bookingId!));
  const unconfirmed = bookings.filter((b) => b.status === "pending" && paid.has(b.id)).map((b) => b.id);
  if (unconfirmed.length) await tx.update(booking).set({ status: "rejected", decidedAt: new Date(now) }).where(inArray(booking.id, unconfirmed));
  for (const bookingId of paid) await decideRefundAndTell(tx, deps, bookingId, now);
  const unpaid = locked.filter((p) => UNPAID_STATES.includes(p.status));
  if (deps.cipher) await keepRefundNotices(tx, deps.cipher, unpaid);
  else if (unpaid.length) logger.warn("payment.refund_notice_missing", { payments: unpaid.length, reason: "key_unreadable" });
  return { open: open.map((p) => p.id), closeCheckout: deps.closeCheckout };
}

/**
 * Closes the checkouts a committed deletion left open, the way the hold's end does: a payment that
 * went through meanwhile is refunded in full (its booking is gone) and the booker is emailed. When
 * the provider can't be reached or payments are off, the close queued in the deletion retries.
 */
export async function closeAfterDelete(...settled: Settled[]): Promise<void> {
  for (const { open, closeCheckout } of settled) {
    if (!open.length) continue;
    if (!closeCheckout) {
      logger.warn("payment.checkouts_left_to_job", { open: open.length, reason: "payments_off" });
      continue;
    }
    for (let i = 0; i < open.length; i += CLOSE_CONCURRENCY) {
      await Promise.all(
        open.slice(i, i + CLOSE_CONCURRENCY).map(async (id) => {
          try {
            await closeCheckout(id);
          } catch (error) {
            logger.warn("payment.checkout_close_failed", { paymentId: id, ...errorSummary(error) });
          }
        }),
      );
    }
  }
}
