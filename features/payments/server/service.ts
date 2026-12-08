import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { attendee, booking, eventType, payment, type PaymentRow } from "@/db/schema";
import { deactivate, MIN, needsConfirmation } from "@/features/bookings/server/core";
import type { Cipher } from "@/lib/crypto/encryption";
import { newId } from "@/lib/ids";
import { stableJobId } from "@/lib/jobs/job-id";
import type { QueueKey, QueuePayload } from "@/lib/jobs/queues";
import type { FetchLike } from "@/lib/integrations/types";
import { errorSummary, logger } from "@/lib/logger";
import { refundAmount } from "@/lib/payments/money";
import { PaymentProviderError } from "@/lib/payments/types";
import { type PaymentConfig, paymentContext } from "./config";
import { queueRefundNotice } from "./refund-notice";
import { mismatchFields, recordAmountMismatch } from "./review";

/**
 * The paid-booking lifecycle (PAY-002…005, ADR-0016):
 *
 * 1. A booking of a paid event type is created `awaiting_payment`; its host rows are active, so
 *    the slot is held. In the same transaction `holdForPayment` writes the pending payment and
 *    queues `payment.expire` for the end of the hold, so every hold ends even if the checkout never
 *    opens. `startCheckout` then opens the provider's checkout and records its id.
 * 2. The provider's signed webhook (`confirmPaid`) confirms it: `accepted`, or `pending` when the
 *    host confirms bookings, and only then do the usual emails, calendar events and webhooks run.
 * 3. Unpaid at the end of the hold: the checkout is closed and the booking released (cancelled by
 *    the system, no emails: the booker never had a confirmation). A payment that still arrives for
 *    a released, cancelled or deleted booking is refunded in full, and the booker is emailed so.
 * 4. Cancelling or declining a paid booking decides the refund once (`decideRefund`) and queues
 *    `payment.refund`, which asks the provider with an idempotency key.
 */

/** Enqueues a job inside the caller's transaction. */
export type TxEnqueue = <K extends QueueKey>(tx: Tx, key: K, payload: QueuePayload<K>, options?: { id?: string; startAfter?: Date }) => Promise<void>;

export type PaymentDeps = {
  db: Database;
  cipher: Cipher;
  config: PaymentConfig;
  fetch: FetchLike;
  enqueue: TxEnqueue;
  now: () => number;
};

/** Stripe accepts a Checkout Session expiry between 30 minutes and 24 hours after it was made. */
const MIN_CHECKOUT_MINUTES = 31;
const MAX_CHECKOUT_MINUTES = 24 * 60 - 1;
export const PAID_STATES = ["paid", "partially_refunded", "refunded"] as const;

export type PaymentSummary = Pick<PaymentRow, "id" | "amount" | "currency" | "status" | "refundedAmount" | "checkoutUrl" | "holdUntil" | "paidAt">;

/** The booking's latest payment, for pages, emails and webhook payloads. */
export async function paymentForBooking(db: Database | Tx, bookingId: string): Promise<PaymentSummary | null> {
  const [row] = await db
    .select({
      id: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      refundedAmount: payment.refundedAmount,
      checkoutUrl: payment.checkoutUrl,
      holdUntil: payment.holdUntil,
      paidAt: payment.paidAt,
    })
    .from(payment)
    .where(eq(payment.bookingId, bookingId))
    .orderBy(desc(payment.createdAt))
    .limit(1);
  return row ?? null;
}

/** A rescheduled paid booking keeps its payment: it moves to the new booking (no second charge). */
export async function carryPayment(tx: Tx, fromBookingId: string, toBookingId: string): Promise<boolean> {
  const moved = await tx
    .update(payment)
    .set({ bookingId: toBookingId })
    .where(and(eq(payment.bookingId, fromBookingId), inArray(payment.status, [...PAID_STATES])))
    .returning({ id: payment.id });
  return moved.length > 0;
}

export async function hasPaidPayment(tx: Database | Tx, bookingId: string): Promise<boolean> {
  const [row] = await tx.select({ id: payment.id }).from(payment).where(and(eq(payment.bookingId, bookingId), eq(payment.status, "paid"))).limit(1);
  return Boolean(row);
}

/** Frees a held slot: the booking was never paid. No emails: the booker never got a confirmation. */
async function release(tx: Tx, row: typeof booking.$inferSelect, now: number) {
  await deactivate(tx, row.id);
  await tx
    .update(booking)
    .set({ status: "cancelled", cancelledBy: "system", cancelledAt: new Date(now), manageTokenSealed: null, pendingTokenSealed: null, sequence: row.sequence + 1 })
    .where(eq(booking.id, row.id));
}

export class CheckoutFailure extends Error {
  constructor(cause: unknown) {
    super("checkout could not be started", { cause });
    this.name = "CheckoutFailure";
  }
}

/**
 * Called in the booking's own transaction: writes the pending payment and queues the end of the
 * hold, so the slot is always released if nobody pays, whatever happens to the checkout.
 */
export async function holdForPayment(
  tx: Tx,
  enqueue: TxEnqueue,
  input: { bookingId: string; provider: PaymentRow["provider"]; amount: number; currency: string; holdUntil: number },
): Promise<string> {
  const paymentId = newId();
  await tx.insert(payment).values({
    id: paymentId,
    bookingId: input.bookingId,
    provider: input.provider,
    amount: input.amount,
    currency: input.currency,
    holdUntil: new Date(input.holdUntil),
  });
  await enqueue(tx, "paymentExpire", { paymentId }, { id: stableJobId(`payment-expire:${paymentId}`), startAfter: new Date(input.holdUntil) });
  return paymentId;
}

/**
 * Opens the provider's checkout for a booking that waits for payment and returns where to send
 * the booker. When the provider refuses or can't be reached, the booking is released at once.
 */
export async function startCheckout(
  deps: PaymentDeps & { appUrl: string },
  input: { bookingId: string; token: string; locale?: string },
): Promise<{ redirectUrl: string }> {
  const now = deps.now();
  const [row] = await deps.db
    .select({ booking, payment, eventTitle: eventType.title })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .innerJoin(payment, and(eq(payment.bookingId, booking.id), eq(payment.status, "pending"), isNull(payment.externalId)))
    .where(eq(booking.id, input.bookingId));
  if (!row || row.booking.status !== "awaiting_payment") throw new Error("booking does not wait for payment");
  const p = row.payment;
  const [booker] = await deps.db
    .select({ email: attendee.email })
    .from(attendee)
    .where(and(eq(attendee.bookingId, row.booking.id), eq(attendee.isGuest, false)))
    .limit(1);
  const uid = row.booking.uid;
  const page = `${deps.appUrl}/booking/${encodeURIComponent(uid)}?token=${encodeURIComponent(input.token)}`;
  const holdMs = p.holdUntil.getTime() - now;
  let checkout: { redirectUrl: string; externalId: string };
  try {
    checkout = await deps.config.adapter.createCheckout(paymentContext(deps.config, deps.fetch), {
      paymentId: p.id,
      bookingUid: uid,
      description: row.eventTitle,
      amount: p.amount,
      currency: p.currency,
      customerEmail: booker?.email ?? "",
      locale: input.locale,
      successUrl: `${page}&paid=1`,
      cancelUrl: page,
      // Open a little longer than the hold, so the expiry job (not the provider) ends it.
      expiresAt: now + Math.min(Math.max(holdMs + MIN, MIN_CHECKOUT_MINUTES * MIN), MAX_CHECKOUT_MINUTES * MIN),
    });
  } catch (error) {
    logger.error("payment.checkout_failed", { bookingId: row.booking.id, ...errorSummary(error) });
    await deps.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(payment).where(eq(payment.id, p.id)).for("update");
      if (locked?.status === "pending") await settleUnpaid(tx, locked, "failed", now);
    });
    throw new CheckoutFailure(error);
  }
  const recorded = await deps.db
    .update(payment)
    .set({ externalId: checkout.externalId, checkoutUrl: checkout.redirectUrl })
    .where(and(eq(payment.id, p.id), eq(payment.status, "pending")))
    .returning({ id: payment.id });
  if (recorded.length === 0) {
    // The hold ended (or the booker cancelled) while the checkout opened: close it again.
    await deps.config.adapter.expireCheckout(paymentContext(deps.config, deps.fetch), checkout.externalId).catch(() => undefined);
    throw new CheckoutFailure(new Error("the hold ended before the checkout opened"));
  }
  logger.info("payment.checkout_started", { bookingId: row.booking.id, paymentId: p.id });
  return { redirectUrl: checkout.redirectUrl };
}

export type PaidOutcome = "confirmed" | "refunded" | "duplicate" | "unknown";

/**
 * The provider confirmed a payment (signed webhook, or the expiry job asking the provider). The
 * booking is confirmed when it still holds its slot; otherwise the money goes back in full. A
 * charge other than the price is kept on the row and marked for review (`review.ts`).
 */
export async function confirmPaid(
  deps: Pick<PaymentDeps, "db" | "cipher" | "enqueue" | "now"> & { provider: PaymentRow["provider"] },
  event: { externalId: string; externalPaymentId: string | null; amount: number; currency: string },
): Promise<PaidOutcome> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const [p] = await tx.select().from(payment).where(and(eq(payment.provider, deps.provider), eq(payment.externalId, event.externalId))).for("update");
    if (!p) return "unknown";
    if ((PAID_STATES as readonly string[]).includes(p.status)) return "duplicate";
    // Charged something other than the price: the row keeps what was charged, and the price for review.
    const mismatch = mismatchFields(p, event);
    await tx
      .update(payment)
      .set({ status: "paid", externalPaymentId: event.externalPaymentId, paidAt: new Date(now), checkoutUrl: null, ...mismatch })
      .where(eq(payment.id, p.id));
    const b = p.bookingId ? (await tx.select().from(booking).where(eq(booking.id, p.bookingId)).for("update"))[0] : undefined;
    if (mismatch) await recordAmountMismatch(tx, p, event, b?.uid ?? null);
    const paid: PaymentRow = { ...p, ...mismatch };
    if (b?.status !== "awaiting_payment") {
      // Released, cancelled, or gone with its host's account before the money arrived: give it all back.
      await recordRefund(tx, deps.enqueue, paid, paid.amount, now);
      // The booker paid for a booking that had ended: they are told the money goes back.
      await queueRefundNotice(tx, deps, paid, { amount: paid.amount, refunded: paid.amount, currency: paid.currency });
      logger.info("payment.refund_late_payment", { paymentId: p.id });
      return "refunded";
    }
    const [et] = await tx
      .select({ requiresConfirmation: eventType.requiresConfirmation, confirmationThresholdMinutes: eventType.confirmationThresholdMinutes })
      .from(eventType)
      .where(eq(eventType.id, b.eventTypeId));
    const pending = et ? needsConfirmation(et, b.startAt.getTime(), now) : false;
    const token = b.manageTokenSealed ? deps.cipher.decrypt(b.manageTokenSealed, b.id) : null;
    await tx
      .update(booking)
      .set({ status: pending ? "pending" : "accepted", ...(pending && token && { pendingTokenSealed: deps.cipher.encrypt(token, b.id) }) })
      .where(eq(booking.id, b.id));
    await deps.enqueue(
      tx,
      "bookingProcess",
      { bookingId: b.id, event: pending ? "requested" : "created", paid: true, ...(token && { sealedToken: deps.cipher.encrypt(token) }) },
      { id: stableJobId(`booking-paid:${b.id}`) },
    );
    logger.info("payment.confirmed", { paymentId: p.id, bookingId: b.id });
    return "confirmed";
  });
}

/** The checkout ended unpaid (expired or a declined delayed payment): the slot is released. */
export async function markUnpaid(
  deps: Pick<PaymentDeps, "db" | "now"> & { provider: PaymentRow["provider"] },
  externalId: string,
  status: "expired" | "failed",
): Promise<boolean> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const [p] = await tx.select().from(payment).where(and(eq(payment.provider, deps.provider), eq(payment.externalId, externalId))).for("update");
    if (!p || p.status !== "pending") return false;
    await settleUnpaid(tx, p, status, now);
    return true;
  });
}

/** Ends a pending payment unpaid and frees the slot its booking held. */
async function settleUnpaid(tx: Tx, p: PaymentRow, status: "expired" | "failed", now: number) {
  await tx.update(payment).set({ status, checkoutUrl: null }).where(eq(payment.id, p.id));
  // A payment whose booking is gone (its host's account was deleted) has no slot left to free.
  const [b] = p.bookingId ? await tx.select().from(booking).where(eq(booking.id, p.bookingId)).for("update") : [];
  if (b?.status === "awaiting_payment") await release(tx, b, now);
  logger.info("payment.released", { paymentId: p.id, status });
}

/** Refunds the provider reports itself (e.g. made in its dashboard) are mirrored on the row. */
export async function recordProviderRefund(db: Database, provider: PaymentRow["provider"], externalPaymentId: string, amountRefunded: number, now: number) {
  await db
    .update(payment)
    .set({
      refundedAmount: sql`LEAST(${payment.amount}, GREATEST(${payment.refundedAmount}, ${amountRefunded}))`,
      providerRefundedAmount: sql`LEAST(${payment.amount}, GREATEST(${payment.providerRefundedAmount}, ${amountRefunded}))`,
      status: sql`CASE WHEN GREATEST(${payment.refundedAmount}, ${amountRefunded}) >= ${payment.amount} THEN 'refunded'::payment_status ELSE 'partially_refunded'::payment_status END`,
      refundedAt: new Date(now),
    })
    .where(and(eq(payment.provider, provider), eq(payment.externalPaymentId, externalPaymentId), inArray(payment.status, [...PAID_STATES]), sql`${amountRefunded} > 0`));
}

/** Raises what goes back to `amount` in total and queues sending the difference. */
async function recordRefund(tx: Tx, enqueue: TxEnqueue, p: PaymentRow, amount: number, now: number) {
  if (amount <= p.refundedAmount) return;
  await tx
    .update(payment)
    .set({ refundedAmount: amount, status: amount >= p.amount ? "refunded" : "partially_refunded", refundedAt: new Date(now) })
    .where(eq(payment.id, p.id));
  await enqueue(tx, "paymentRefund", { paymentId: p.id }, { id: stableJobId(`payment-refund:${p.id}:${amount}`) });
}

export type RefundDecision = { amount: number; currency: string; refunded: number } | null;

/**
 * Decides once what goes back for a cancelled or declined booking (PAY-004) and queues the refund.
 * Called again (a retried job), it reports the decision already made.
 */
export async function decideRefund(db: Database, enqueue: TxEnqueue, bookingId: string, now: number): Promise<RefundDecision> {
  return db.transaction((tx) => decideRefundIn(tx, enqueue, bookingId, now));
}

/** `decideRefund` inside the caller's transaction, e.g. the one that cancels the booking, so both commit together. */
export async function decideRefundIn(tx: Tx, enqueue: TxEnqueue, bookingId: string, now: number): Promise<RefundDecision> {
  const [p] = await tx
    .select()
    .from(payment)
    .where(and(eq(payment.bookingId, bookingId), inArray(payment.status, [...PAID_STATES])))
    .orderBy(desc(payment.createdAt))
    .limit(1)
    .for("update");
  if (!p) return null;
  const [row] = await tx
    .select({ status: booking.status, cancelledBy: booking.cancelledBy, cancelledAt: booking.cancelledAt, decidedAt: booking.decidedAt, startAt: booking.startAt, policy: eventType.refundPolicy })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .where(eq(booking.id, bookingId));
  if (!row || (row.status !== "cancelled" && row.status !== "rejected")) return { amount: p.amount, currency: p.currency, refunded: p.refundedAmount };
  const amount = refundAmount({
    policy: row.policy,
    paid: p.amount,
    by: row.status === "rejected" ? "rejected" : (row.cancelledBy ?? "system"),
    startAt: row.startAt.getTime(),
    cancelledAt: (row.cancelledAt ?? row.decidedAt ?? new Date(now)).getTime(),
  });
  // The same inputs give the same amount, so a retried job queues nothing new. A refund made at
  // the provider before counts towards it; anything more the policy grants is still sent.
  await recordRefund(tx, enqueue, p, amount, now);
  return { amount: p.amount, currency: p.currency, refunded: Math.max(amount, p.refundedAmount) };
}

/** The booking was cancelled before it was paid: close the checkout now instead of at the hold's end. */
export async function closeUnpaidCheckout(tx: Tx, enqueue: TxEnqueue, bookingId: string): Promise<boolean> {
  const [p] = await tx.select({ id: payment.id }).from(payment).where(and(eq(payment.bookingId, bookingId), eq(payment.status, "pending"))).limit(1);
  if (!p) return false;
  await enqueue(tx, "paymentExpire", { paymentId: p.id }, { id: stableJobId(`payment-close:${p.id}`) });
  return true;
}

/**
 * `payment.expire`: the hold is over (or the booking was cancelled unpaid). Asks the provider
 * first, so a payment made in the last second still confirms the booking.
 */
export async function expirePayment(deps: PaymentDeps, paymentId: string): Promise<void> {
  const [p] = await deps.db.select().from(payment).where(eq(payment.id, paymentId));
  if (!p || p.status !== "pending") return;
  if (!p.externalId) {
    // The checkout never opened (the request failed or the process stopped): just end the hold.
    const now = deps.now();
    await deps.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(payment).where(eq(payment.id, paymentId)).for("update");
      if (locked?.status === "pending" && !locked.externalId) await settleUnpaid(tx, locked, "expired", now);
    });
    const [after] = await deps.db.select().from(payment).where(eq(payment.id, paymentId));
    if (after?.status !== "pending" || !after.externalId) return;
    p.externalId = after.externalId;
  }
  const externalId = p.externalId;
  const ctx = paymentContext(deps.config, deps.fetch);
  const adapter = deps.config.adapter;
  const confirmIfPaid = async (): Promise<boolean> => {
    const state = await adapter.getCheckout(ctx, externalId);
    if (state.status !== "paid") return false;
    await confirmPaid({ ...deps, provider: p.provider }, { externalId, externalPaymentId: state.externalPaymentId, amount: state.amount, currency: state.currency });
    return true;
  };
  const processing = async () => {
    // Finished with a method that settles later: the hold stays until the provider reports the outcome.
    if ((await adapter.getCheckout(ctx, externalId)).status !== "processing") return false;
    logger.info("payment.processing_at_hold_end", { paymentId });
    return true;
  };
  if (await confirmIfPaid()) return;
  if (await processing()) return;
  await adapter.expireCheckout(ctx, externalId);
  if (await confirmIfPaid()) return;
  if (await processing()) return;
  await markUnpaid({ ...deps, provider: p.provider }, externalId, "expired");
}

/** `payment.refund`: sends the refund recorded on the row; the idempotency key makes retries safe. */
export async function sendRefund(deps: Pick<PaymentDeps, "db" | "config" | "fetch">, paymentId: string): Promise<void> {
  const [p] = await deps.db.select().from(payment).where(eq(payment.id, paymentId));
  const due = p ? p.refundedAmount - p.providerRefundedAmount : 0;
  if (!p || due <= 0) return;
  if (!p.externalPaymentId) {
    logger.error("payment.refund_without_payment_id", { paymentId });
    return;
  }
  try {
    await deps.config.adapter.refund(paymentContext(deps.config, deps.fetch), {
      externalPaymentId: p.externalPaymentId,
      amount: due,
      idempotencyKey: `refund:${p.id}:${p.refundedAmount}`,
    });
    await deps.db
      .update(payment)
      .set({ providerRefundedAmount: sql`GREATEST(${payment.providerRefundedAmount}, ${p.refundedAmount})` })
      .where(eq(payment.id, p.id));
    logger.info("payment.refunded", { paymentId, amount: due });
  } catch (error) {
    logger.error("payment.refund_failed", { paymentId, retryable: error instanceof PaymentProviderError && error.retryable, ...errorSummary(error) });
    throw error;
  }
}
