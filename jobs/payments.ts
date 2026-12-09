import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { auditEvent, booking, payment } from "@/db/schema";
import { recordAudit } from "@/features/audit/server/record";
import { loadPaymentConfig } from "@/features/payments/server/config";
import { tellIfUntold } from "@/features/payments/server/deletion";
import { expirePayment, sendRefund, type TxEnqueue } from "@/features/payments/server/service";
import type { Cipher } from "@/lib/crypto/encryption";
import type { Env } from "@/lib/env";
import type { FetchLike } from "@/lib/integrations/types";
import { logger } from "@/lib/logger";
import { paymentExpirePayload, paymentRefundPayload, paymentTellPayload } from "@/lib/jobs/queues";

export type PaymentJobDeps = { db: Database; cipher: Cipher; env: Env; fetch: FetchLike; enqueue: TxEnqueue; now?: () => number };

/** The provider account is read per job, so keys an administrator changes apply at once. */
async function config(deps: PaymentJobDeps) {
  const loaded = await loadPaymentConfig(deps.db, deps.env, deps.cipher);
  // Throwing keeps the job (and the money it concerns) visible until payments are set up again.
  if (!loaded) throw new Error("Payments are not configured; the job is retried");
  return loaded;
}

/** `payment.expire` (PAY-003): releases an unpaid hold, or confirms a payment that came in late. */
export function createPaymentExpireHandler(deps: PaymentJobDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const { paymentId } = paymentExpirePayload.parse(job.data);
      await expirePayment({ ...deps, config: await config(deps), now: deps.now ?? Date.now }, paymentId);
      logger.info("payment.expire_done", { jobId: job.id });
    }
  };
}

/** `payment.refund` (PAY-004): sends the refund recorded on the payment row. */
export function createPaymentRefundHandler(deps: PaymentJobDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const { paymentId } = paymentRefundPayload.parse(job.data);
      await sendRefund({ ...deps, config: await config(deps) }, paymentId);
    }
  };
}

/**
 * `payment.tell` (PAY-004): the fallback that tells a booker of a decided refund nobody told them
 * of (`queueTellFallback`). Needs no provider: it only queues the email.
 */
export function createPaymentTellHandler(deps: Pick<PaymentJobDeps, "db" | "cipher" | "enqueue" | "now">) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const { paymentId } = paymentTellPayload.parse(job.data);
      await tellIfUntold(deps.db, { enqueue: deps.enqueue, cipher: deps.cipher }, paymentId, (deps.now ?? Date.now)());
    }
  };
}

type DeadKey = "paymentExpire" | "paymentRefund";
const DEAD_ACTION = { paymentExpire: "payment.checkout_close_failed", paymentRefund: "payment.refund_failed" } as const;

/** Why the job gave up, as far as the worker can tell now. */
async function deadReason(deps: Pick<PaymentJobDeps, "db" | "env" | "cipher">): Promise<"payments_off" | "payments_unreadable" | "provider_error"> {
  try {
    return (await loadPaymentConfig(deps.db, deps.env, deps.cipher)) ? "provider_error" : "payments_off";
  } catch {
    return "payments_unreadable";
  }
}

/**
 * `payment.expire.dead` and `payment.refund.dead`: a close or a refund that spent its retries (for
 * example while payments were switched off) is recorded in the audit log (ADM-010), so an
 * administrator sees the checkout left open or the money not sent, with the Stripe ids to finish
 * it by hand. Recorded once per dead job, however often pg-boss delivers it.
 */
export function createPaymentDeadHandler(deps: Pick<PaymentJobDeps, "db" | "env" | "cipher">, key: DeadKey) {
  const action = DEAD_ACTION[key];
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const parsed = (key === "paymentExpire" ? paymentExpirePayload : paymentRefundPayload).safeParse(job.data);
      const paymentId = parsed.success ? parsed.data.paymentId : null;
      const [seen] = await deps.db
        .select({ id: auditEvent.id })
        .from(auditEvent)
        .where(and(eq(auditEvent.action, action), sql`${auditEvent.data}->>'job' = ${job.id}`))
        .limit(1);
      if (seen) continue;
      const [p] = paymentId ? await deps.db.select({ payment, uid: booking.uid }).from(payment).leftJoin(booking, eq(booking.id, payment.bookingId)).where(eq(payment.id, paymentId)) : [];
      const row = p?.payment;
      const money = row && { amount: row.amount, currency: row.currency, status: row.status, ...(p.uid && { booking: p.uid }) };
      const data =
        key === "paymentExpire"
          ? { ...money, ...(row?.externalId && { checkout: row.externalId }) }
          : { ...money, ...(row && { refunded: row.refundedAmount, sent: row.providerRefundedAmount }), ...(row?.externalPaymentId && { paymentIntent: row.externalPaymentId }) };
      await recordAudit(deps.db, {
        action,
        actor: null,
        target: { type: "payment", id: paymentId ?? job.id, label: (key === "paymentExpire" ? row?.externalId : row?.externalPaymentId) ?? null },
        data: { reason: await deadReason(deps), ...data, job: job.id },
      });
      logger.error("payment.job_dead", { action, paymentId, jobId: job.id });
    }
  };
}
