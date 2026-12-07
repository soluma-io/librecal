import { and, desc, eq, inArray, sql } from "drizzle-orm";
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

/**
 * The paid-booking lifecycle (PAY-002…005, ADR-0016):
 *
 * 1. A booking of a paid event type is created `awaiting_payment`; its host rows are active, so
 *    the slot is held. `startCheckout` opens the provider's checkout and queues `payment.expire`
 *    for the end of the hold.
 * 2. The provider's signed webhook (`confirmPaid`) confirms it: `accepted`, or `pending` when the
 *    host confirms bookings, and only then do the usual emails, calendar events and webhooks run.
 * 3. Unpaid at the end of the hold: the checkout is closed and the booking released (cancelled by
 *    the system, no emails: the booker never had a confirmation). A payment that still arrives for
 *    a released booking is refunded in full.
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

/** Stripe refuses a Checkout Session that expires sooner than 30 minutes after it was made. */
const MIN_CHECKOUT_MINUTES = 31;
const PAID_STATES = ["paid", "partially_refunded", "refunded"] as const;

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
 * Opens the provider's checkout for a booking that waits for payment and returns where to send
 * the booker. When the provider refuses or can't be reached, the booking is released at once.
 */
export async function startCheckout(
  deps: PaymentDeps & { appUrl: string; holdMinutes: number },
  input: { bookingId: string; token: string; locale?: string },
): Promise<{ redirectUrl: string }> {
  const now = deps.now();
  const [row] = await deps.db
    .select({ booking, priceAmount: eventType.priceAmount, priceCurrency: eventType.priceCurrency, eventTitle: eventType.title })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .where(eq(booking.id, input.bookingId));
  if (!row || row.booking.status !== "awaiting_payment" || !row.priceAmount || !row.priceCurrency) throw new Error("booking does not wait for payment");
  const [booker] = await deps.db
    .select({ email: attendee.email })
    .from(attendee)
    .where(and(eq(attendee.bookingId, row.booking.id), eq(attendee.isGuest, false)))
    .limit(1);
  const uid = row.booking.uid;
  const page = `${deps.appUrl}/booking/${encodeURIComponent(uid)}?token=${encodeURIComponent(input.token)}`;
  const holdUntil = now + deps.holdMinutes * MIN;
  const paymentId = newId();
  let checkout: { redirectUrl: string; externalId: string };
  try {
    checkout = await deps.config.adapter.createCheckout(paymentContext(deps.config, deps.fetch), {
      paymentId,
      bookingUid: uid,
      description: row.eventTitle,
      amount: row.priceAmount,
      currency: row.priceCurrency,
      customerEmail: booker?.email ?? "",
      locale: input.locale,
      successUrl: `${page}&paid=1`,
      cancelUrl: page,
      expiresAt: now + Math.max(deps.holdMinutes + 1, MIN_CHECKOUT_MINUTES) * MIN,
    });
  } catch (error) {
    logger.error("payment.checkout_failed", { bookingId: row.booking.id, ...errorSummary(error) });
    await deps.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(booking).where(eq(booking.id, row.booking.id)).for("update");
      if (locked?.status === "awaiting_payment") await release(tx, locked, now);
    });
    throw new CheckoutFailure(error);
  }
  await deps.db.transaction(async (tx) => {
    await tx.insert(payment).values({
      id: paymentId,
      bookingId: row.booking.id,
      provider: deps.config.adapter.id,
      externalId: checkout.externalId,
      amount: row.priceAmount!,
      currency: row.priceCurrency!,
      checkoutUrl: checkout.redirectUrl,
      holdUntil: new Date(holdUntil),
    });
    await deps.enqueue(tx, "paymentExpire", { paymentId }, { id: stableJobId(`payment-expire:${paymentId}`), startAfter: new Date(holdUntil) });
  });
  logger.info("payment.checkout_started", { bookingId: row.booking.id, paymentId });
  return { redirectUrl: checkout.redirectUrl };
}

export type PaidOutcome = "confirmed" | "refunded" | "duplicate" | "unknown";

/**
 * The provider confirmed a payment (signed webhook, or the expiry job asking the provider). The
 * booking is confirmed when it still holds its slot; otherwise the money goes back in full.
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
    if (event.amount !== p.amount || event.currency !== p.currency) {
      logger.warn("payment.amount_mismatch", { paymentId: p.id, expected: p.amount, got: event.amount });
    }
    await tx
      .update(payment)
      .set({ status: "paid", externalPaymentId: event.externalPaymentId, paidAt: new Date(now), checkoutUrl: null })
      .where(eq(payment.id, p.id));
    const [b] = await tx.select().from(booking).where(eq(booking.id, p.bookingId)).for("update");
    if (b?.status !== "awaiting_payment") {
      // Released (or cancelled by the booker) before the money arrived: give it all back.
      await recordRefund(tx, deps.enqueue, p, p.amount, now);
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
    await tx.update(payment).set({ status, checkoutUrl: null }).where(eq(payment.id, p.id));
    const [b] = await tx.select().from(booking).where(eq(booking.id, p.bookingId)).for("update");
    if (b?.status === "awaiting_payment") await release(tx, b, now);
    logger.info("payment.released", { paymentId: p.id, status });
    return true;
  });
}

/** Refunds the provider reports itself (e.g. made in its dashboard) are mirrored on the row. */
export async function recordProviderRefund(db: Database, provider: PaymentRow["provider"], externalPaymentId: string, amountRefunded: number, now: number) {
  await db
    .update(payment)
    .set({
      refundedAmount: sql`LEAST(${payment.amount}, GREATEST(${payment.refundedAmount}, ${amountRefunded}))`,
      status: sql`CASE WHEN GREATEST(${payment.refundedAmount}, ${amountRefunded}) >= ${payment.amount} THEN 'refunded'::payment_status ELSE 'partially_refunded'::payment_status END`,
      refundedAt: new Date(now),
    })
    .where(and(eq(payment.provider, provider), eq(payment.externalPaymentId, externalPaymentId), inArray(payment.status, [...PAID_STATES]), sql`${amountRefunded} > 0`));
}

async function recordRefund(tx: Tx, enqueue: TxEnqueue, p: PaymentRow, amount: number, now: number) {
  if (amount <= 0) return;
  await tx
    .update(payment)
    .set({ refundedAmount: amount, status: amount >= p.amount ? "refunded" : "partially_refunded", refundedAt: new Date(now) })
    .where(eq(payment.id, p.id));
  await enqueue(tx, "paymentRefund", { paymentId: p.id }, { id: stableJobId(`payment-refund:${p.id}`) });
}

export type RefundDecision = { amount: number; currency: string; refunded: number } | null;

/**
 * Decides once what goes back for a cancelled or declined booking (PAY-004) and queues the refund.
 * Called again (a retried job), it reports the decision already made.
 */
export async function decideRefund(db: Database, enqueue: TxEnqueue, bookingId: string, now: number): Promise<RefundDecision> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(payment)
      .where(and(eq(payment.bookingId, bookingId), inArray(payment.status, [...PAID_STATES])))
      .orderBy(desc(payment.createdAt))
      .limit(1)
      .for("update");
    if (!p) return null;
    if (p.status !== "paid" || p.refundedAmount > 0) return { amount: p.amount, currency: p.currency, refunded: p.refundedAmount };
    const [row] = await tx
      .select({ status: booking.status, cancelledBy: booking.cancelledBy, cancelledAt: booking.cancelledAt, decidedAt: booking.decidedAt, startAt: booking.startAt, policy: eventType.refundPolicy })
      .from(booking)
      .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
      .where(eq(booking.id, bookingId));
    if (!row || (row.status !== "cancelled" && row.status !== "rejected")) return { amount: p.amount, currency: p.currency, refunded: 0 };
    const amount = refundAmount({
      policy: row.policy,
      paid: p.amount,
      by: row.status === "rejected" ? "rejected" : (row.cancelledBy ?? "system"),
      startAt: row.startAt.getTime(),
      cancelledAt: (row.cancelledAt ?? row.decidedAt ?? new Date(now)).getTime(),
    });
    await recordRefund(tx, enqueue, p, amount, now);
    return { amount: p.amount, currency: p.currency, refunded: amount };
  });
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
  const ctx = paymentContext(deps.config, deps.fetch);
  const adapter = deps.config.adapter;
  const confirmIfPaid = async (): Promise<boolean> => {
    const state = await adapter.getCheckout(ctx, p.externalId);
    if (state.status !== "paid") return false;
    await confirmPaid({ ...deps, provider: p.provider }, { externalId: p.externalId, externalPaymentId: state.externalPaymentId, amount: state.amount, currency: state.currency });
    return true;
  };
  if (await confirmIfPaid()) return;
  await adapter.expireCheckout(ctx, p.externalId);
  if (await confirmIfPaid()) return;
  await markUnpaid({ ...deps, provider: p.provider }, p.externalId, "expired");
}

/** `payment.refund`: sends the refund recorded on the row; the idempotency key makes retries safe. */
export async function sendRefund(deps: Pick<PaymentDeps, "db" | "config" | "fetch">, paymentId: string): Promise<void> {
  const [p] = await deps.db.select().from(payment).where(eq(payment.id, paymentId));
  if (!p || p.refundedAmount <= 0) return;
  if (!p.externalPaymentId) {
    logger.error("payment.refund_without_payment_id", { paymentId });
    return;
  }
  try {
    await deps.config.adapter.refund(paymentContext(deps.config, deps.fetch), {
      externalPaymentId: p.externalPaymentId,
      amount: p.refundedAmount,
      idempotencyKey: `refund:${p.id}:${p.refundedAmount}`,
    });
    logger.info("payment.refunded", { paymentId, amount: p.refundedAmount });
  } catch (error) {
    logger.error("payment.refund_failed", { paymentId, retryable: error instanceof PaymentProviderError && error.retryable, ...errorSummary(error) });
    throw error;
  }
}
