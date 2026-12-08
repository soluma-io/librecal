import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import type { Database } from "@/db/client";
import type { DeletionPayments } from "@/features/account/server/service";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { errorSummary, logger } from "@/lib/logger";
import { loadPaymentConfig, paymentFetch } from "./config";
import { expirePayment, type TxEnqueue } from "./service";

/** Enqueues inside the caller's transaction from the web process (the worker has its own). */
export const enqueueInTx: TxEnqueue = async (tx, key, payload, options) => {
  await enqueue(key, payload, { ...options, db: fromDrizzle(tx, sql) });
};

/** What deleting an account needs to settle its money from the web process (ADM-006, PAY-004). */
export async function deletionPayments(db: Database): Promise<DeletionPayments> {
  const env = getEnv();
  const cipher = cipherFromEnv(env);
  // A key that no longer decrypts must not stop the deletion: the queued closes wait for payments.
  const config = await loadPaymentConfig(db, env, cipher).catch((error: unknown) => {
    logger.error("payment.config_unreadable", errorSummary(error));
    return null;
  });
  return {
    enqueue: enqueueInTx,
    closeCheckout: config ? (paymentId) => expirePayment({ db, cipher, config, fetch: paymentFetch, enqueue: enqueueInTx, now: Date.now }, paymentId) : null,
  };
}
