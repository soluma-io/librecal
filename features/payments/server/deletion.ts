import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { booking, payment } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { stableJobId } from "@/lib/jobs/job-id";
import { errorSummary, logger } from "@/lib/logger";
import { type EmailRequest, sealEmail } from "@/lib/jobs/queues";
import { buildRefundNotice, keepRefundNotices, markRefundTold, queueDecidedRefundNotice, refundDecidedJobId, refundToldAlready } from "./refund-notice";
import { decideRefundIn, PAID_STATES, type RefundDecision, type TxEnqueue } from "./service";

/**
 * Bookings deleted with what they belong to (PAY-003/004): an account, an event type, a managed
 * copy taken from a member, a team. The payment rows outlive them (`payment.booking_id` is set to
 * null), so refunds, the expiry job and the provider's webhooks still resolve afterwards. What has
 * to happen while the bookings still exist happens here, in the deleting transaction:
 * - a cancelled or declined paid booking whose own job had not decided the refund yet (that job
 *   finds the booking gone) gets it decided, by its policy, and its booker is emailed;
 * - a refund the job decided but had not told yet (it stopped to retry its calendar sync, say)
 *   is told by the deletion instead, from the notice the job kept on the payment;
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
  /** Sends the refund recorded on a payment now, as `payment.refund` does; absent when payments are switched off. */
  sendRefund?: ((paymentId: string) => Promise<void>) | null;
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
 * when its booker has not been told of it (`payment.refund_told_amount`), queues their email in
 * the same transaction: the cancellation or decline email with its refund line, also when nothing
 * goes back (it says so, and why). Whoever tells the booker first records it, so the booking's
 * own job, if it still runs, does not tell them again, and neither does a later deletion.
 */
export async function decideRefundAndTell(
  tx: Tx,
  payments: Pick<DeletionPayments, "enqueue" | "cipher">,
  bookingId: string,
  now: number,
): Promise<RefundDecision> {
  const before = await lockPaidPayment(tx, bookingId);
  if (!before) return null;
  const decision = await decideRefundIn(tx, payments.enqueue, bookingId, now);
  if (!decision) return decision;
  // A paid booking still on (one that took place) has nothing to tell.
  const [row] = await tx.select({ status: booking.status }).from(booking).where(eq(booking.id, bookingId));
  if (row?.status !== "cancelled" && row?.status !== "rejected") return decision;
  if (await refundToldAlready(tx, before.id, decision.refunded)) {
    if (before.owed) await tx.update(payment).set({ refundNoticeSealed: null }).where(eq(payment.id, before.id));
    return decision;
  }
  if (!payments.cipher) {
    logger.warn("payment.refund_notice_missing", { paymentId: before.id, reason: "key_unreadable", owed: before.owed });
    return decision;
  }
  await queueDecidedRefundNotice(tx, { cipher: payments.cipher, enqueue: payments.enqueue }, before.id, bookingId, decision);
  return decision;
}

/** How long the fallback waits: well past the booking job's retries, so that job tells first. */
export const TELL_FALLBACK_MS = 30 * 60_000;

/**
 * Queues `payment.tell` for a refund decided but not told yet: if neither the booking's job nor a
 * deletion has told the booker by the time it runs (the job died, or it had run before the refund
 * was decided), it tells them. One per payment and amount.
 */
export async function queueTellFallback(tx: Tx, enqueue: TxEnqueue, paymentId: string, refunded: number, now: number): Promise<void> {
  await enqueue(tx, "paymentTell", { paymentId }, { id: stableJobId(`payment-tell:${paymentId}:${refunded}`), startAfter: new Date(now + TELL_FALLBACK_MS) });
}

/**
 * `decideRefundAndTell` without the telling: the refund is decided, and if the booker is still to
 * hear of it, their notice is kept on the payment as owed (as `decideRefundForJob` keeps it), so
 * the booking's job, the transaction that deletes the booking (even once the refund is sent and the
 * payment `refunded`) or the fallback tells them. Without the key to keep it, told now.
 */
async function decideRefundAndDefer(tx: Tx, payments: Pick<DeletionPayments, "enqueue" | "cipher">, bookingId: string, now: number): Promise<void> {
  if (!payments.cipher) {
    await decideRefundAndTell(tx, payments, bookingId, now);
    return;
  }
  const before = await lockPaidPayment(tx, bookingId);
  if (!before) return;
  const decision = await decideRefundIn(tx, payments.enqueue, bookingId, now);
  if (!decision) return;
  const [row] = await tx.select({ status: booking.status }).from(booking).where(eq(booking.id, bookingId));
  if (row?.status !== "cancelled" && row?.status !== "rejected") return;
  if (before.owed || (await refundToldAlready(tx, before.id, decision.refunded))) return;
  const notice = await buildRefundNotice(tx, bookingId, decision);
  if (!notice) return;
  await tx.update(payment).set({ refundNoticeSealed: payments.cipher.encrypt(JSON.stringify(notice), before.id) }).where(eq(payment.id, before.id));
  await queueTellFallback(tx, payments.enqueue, before.id, decision.refunded, now);
}

/**
 * `payment.tell`: tells the booker of their payment's decided refund unless someone has already
 * (the booking's job, a deletion, a late payment's notice). A booking that is gone was told by the
 * transaction that deleted it.
 */
export async function tellIfUntold(db: Database, deps: Pick<DeletionPayments, "enqueue" | "cipher">, paymentId: string, now: number): Promise<void> {
  const [p] = await db.select({ bookingId: payment.bookingId }).from(payment).where(eq(payment.id, paymentId));
  if (!p?.bookingId) return;
  const bookingId = p.bookingId;
  await db.transaction((tx) => decideRefundAndTell(tx, deps, bookingId, now));
}

/** The open checkouts a deletion left, to close once it has committed. */
export type Settled = { open: string[]; closeCheckout: DeletionPayments["closeCheckout"] };

export const NOTHING_SETTLED: Settled = { open: [], closeCheckout: null };

/**
 * Settles the payments of the bookings matching `doomed` (a condition on `booking`), inside the
 * transaction that deletes them and right before the delete.
 * `deferTelling`: the bookings are not deleted in this transaction (an account's deletion settles
 * once before it asks the provider, and may stop there). A booking cancelled or declined by someone
 * else still has its own job to tell its booker, with the calendar cancellation, so the refund is
 * decided here but told by that job, by the transaction that deletes the booking, or by the
 * fallback (`queueTellFallback`), whichever comes first. The payment rows are locked first,
 * then their bookings: the order `confirmPaid` takes them in. With the bookings locked, a decline
 * or cancellation in flight has either committed (and is settled here) or waits for the delete.
 * A paid request its host never confirmed (its time passed) never took place: it is declined, so
 * it is refunded in full and the booker told, as a declined request is.
 */
export async function settleBeforeDelete(
  tx: Tx,
  payments: () => Promise<DeletionPayments>,
  doomed: SQL,
  now: number,
  options: { deferTelling?: boolean } = {},
): Promise<Settled> {
  const doomedIds = tx.select({ id: booking.id }).from(booking).where(doomed);
  const locked = await tx
    .select({ id: payment.id, bookingId: payment.bookingId, status: payment.status, owed: sql<boolean>`${payment.refundNoticeSealed} is not null` })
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
  // A refund its booking's job decided but did not tell yet (`decideRefundForJob`) is told here.
  const owed = locked.filter((p) => p.owed && (PAID_STATES as readonly string[]).includes(p.status)).map((p) => p.bookingId!);
  for (const bookingId of new Set([...paid, ...owed])) {
    // A booking this call declined has no job of its own to tell its booker: told now, either way.
    if (options.deferTelling && !unconfirmed.includes(bookingId)) await decideRefundAndDefer(tx, deps, bookingId, now);
    else await decideRefundAndTell(tx, deps, bookingId, now);
  }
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


/** The booking's latest paid payment, locked; `owed` when its job decided a refund and has not told it yet. */
async function lockPaidPayment(tx: Tx, bookingId: string) {
  const [row] = await tx
    .select({ id: payment.id, refundedAmount: payment.refundedAmount, owed: sql<boolean>`${payment.refundNoticeSealed} is not null` })
    .from(payment)
    .where(and(eq(payment.bookingId, bookingId), inArray(payment.status, [...PAID_STATES])))
    .orderBy(desc(payment.createdAt))
    .limit(1)
    .for("update");
  return row;
}

/** A refund the booking's job decided and is still to tell the booker of. */
export type OwedRefund = { paymentId: string; refunded: number };

/**
 * The booking job's refund decision (`booking.process`, PAY-004). The job tells the booker only
 * after its calendar sync, which may stop it to retry; if the booking is deleted meanwhile (with
 * its event type, team or host), the retry finds it gone. So when this call decides the refund,
 * the booker's notice is kept on the payment in the same transaction, until the job has queued
 * its email (`tellRefund`); a deletion that finds it tells the booker instead
 * (`settleBeforeDelete`). Both use one email job id (`refundDecidedJobId`), so the booker gets one.
 * Returns the refund the booker is still to be told of, or null.
 */
export async function decideRefundForJob(db: Database, deps: { enqueue: TxEnqueue; cipher: Cipher }, bookingId: string, now: number): Promise<OwedRefund | null> {
  return db.transaction(async (tx) => {
    const before = await lockPaidPayment(tx, bookingId);
    if (!before) return null;
    const decision = await decideRefundIn(tx, deps.enqueue, bookingId, now);
    if (!decision) return null;
    const owed = { paymentId: before.id, refunded: decision.refunded };
    // Decided on an earlier attempt and not told yet.
    if (before.owed) return owed;
    // Told already (an earlier attempt, or a deletion that stopped part-way). A refund of nothing
    // is still told: the booker hears that nothing goes back, and why.
    if (await refundToldAlready(tx, before.id, decision.refunded)) return null;
    const notice = await buildRefundNotice(tx, bookingId, decision);
    if (!notice) return null;
    await tx.update(payment).set({ refundNoticeSealed: deps.cipher.encrypt(JSON.stringify(notice), before.id) }).where(eq(payment.id, before.id));
    // Should this job die before it emails, the booker still hears of the refund.
    await queueTellFallback(tx, deps.enqueue, before.id, decision.refunded, now);
    return owed;
  });
}

/**
 * Queues the booking job's email to the booker about a refund, unless they were told of it already
 * (by an earlier attempt of the job, or by a deletion), and records that they were told, in one
 * transaction. Returns whether it queued the email.
 */
export async function tellRefund(db: Database, deps: { enqueue: TxEnqueue; cipher: Cipher }, paymentId: string, refunded: number, email: EmailRequest): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await markRefundTold(tx, paymentId, refunded))) {
      await tx.update(payment).set({ refundNoticeSealed: null }).where(and(eq(payment.id, paymentId), inArray(payment.status, [...PAID_STATES])));
      return false;
    }
    await deps.enqueue(tx, "emailSend", sealEmail(deps.cipher, email), { id: refundDecidedJobId(paymentId, refunded) });
    return true;
  });
}
