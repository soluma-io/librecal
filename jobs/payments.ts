import type { Database } from "@/db/client";
import { loadPaymentConfig } from "@/features/payments/server/config";
import { expirePayment, sendRefund, type TxEnqueue } from "@/features/payments/server/service";
import type { Cipher } from "@/lib/crypto/encryption";
import type { Env } from "@/lib/env";
import type { FetchLike } from "@/lib/integrations/types";
import { logger } from "@/lib/logger";
import { paymentExpirePayload, paymentRefundPayload } from "@/lib/jobs/queues";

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
