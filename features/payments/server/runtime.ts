import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import type { Database } from "@/db/client";
import type { DeletionEmails } from "@/features/account/server/service";
import type { DeletionPayments } from "./deletion";
import { cipherFromEnv, type Cipher } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { errorSummary, logger } from "@/lib/logger";
import { loadPaymentConfig, paymentFetch } from "./config";
import { expirePayment, sendRefund, type TxEnqueue } from "./service";
import { organizationAppUrl } from "@/lib/tenant/origin";

/** Enqueues inside the caller's transaction from the web process (the worker has its own). */
export const enqueueInTx: TxEnqueue = async (tx, key, payload, options) => {
  await enqueue(key, payload, { ...options, db: fromDrizzle(tx, sql) });
};

/**
 * What an account's deletion needs to queue its attendees' cancellation emails in its transactions.
 * The key is read when the first email is sealed: an account without bookings to email deletes
 * without one, and an email that can't be sealed is logged without holding up its cancellation.
 */
export async function deletionEmails(): Promise<DeletionEmails> {
  const env = getEnv();
  let cipher: Cipher | undefined;
  return {
    appUrl: await organizationAppUrl(),
    get cipher() {
      return (cipher ??= cipherFromEnv(env));
    },
    enqueue: enqueueInTx,
  };
}

/** What a deletion (an account, an event type, a team) needs to settle its money from the web process (ADM-006, PAY-004). */
export async function deletionPayments(db: Database): Promise<DeletionPayments> {
  // A key that can't be read must not stop the deletion: the closes queued with it wait for payments.
  const cipher = (() => {
    try {
      return cipherFromEnv(getEnv());
    } catch (error) {
      logger.error("payment.key_unreadable", errorSummary(error));
      return null;
    }
  })();
  const deps = await (async () => {
    if (!cipher) return null;
    const config = await loadPaymentConfig(db, getEnv(), cipher);
    return config ? { db, cipher, config, fetch: paymentFetch, enqueue: enqueueInTx, now: Date.now } : null;
  })().catch((error: unknown) => {
    logger.error("payment.config_unreadable", errorSummary(error));
    return null;
  });
  return {
    enqueue: enqueueInTx,
    closeCheckout: deps ? (paymentId) => expirePayment(deps, paymentId) : null,
    sendRefund: deps ? (paymentId) => sendRefund(deps, paymentId) : null,
    cipher,
  };
}
