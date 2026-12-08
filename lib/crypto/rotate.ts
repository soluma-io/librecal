import { eq, isNotNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { booking, credential, delegationCredential, payment, paymentSettings, privateLink, webhook } from "@/db/schema";
import { type Cipher, DecryptionError } from "./encryption";

/**
 * Key rotation (NFR-007): re-encrypts every value at rest that is still under
 * ENCRYPTION_KEY_PREVIOUS with ENCRYPTION_KEY. Each column uses its row id as associated data,
 * except the instance's payment keys, which are bound to their column.
 * Idempotent: values already under the current key are skipped, so it can be re-run after an
 * interruption. Queued job payloads (emails, booking jobs) are short-lived and not rewritten —
 * keep the previous key configured until the queue has drained (minutes).
 */

type Row = { id: string; value: string | null };
type Target = {
  name: string;
  load: (db: Database) => Promise<Row[]>;
  save: (db: Database, id: string, value: string) => Promise<unknown>;
  /** Associated data when it isn't the row id. */
  aad?: string;
};
const SETTINGS_ID = 1;

const TARGETS: readonly Target[] = [
  {
    name: "credential",
    load: (db) => db.select({ id: credential.id, value: credential.encryptedPayload }).from(credential).where(isNotNull(credential.encryptedPayload)),
    save: (db, id, value) => db.update(credential).set({ encryptedPayload: value }).where(eq(credential.id, id)),
  },
  {
    // INT-020: a delegation's service account key or app secret.
    name: "delegation_credential",
    load: (db) => db.select({ id: delegationCredential.id, value: delegationCredential.encryptedPayload }).from(delegationCredential),
    save: (db, id, value) => db.update(delegationCredential).set({ encryptedPayload: value }).where(eq(delegationCredential.id, id)),
  },
  {
    name: "webhook",
    load: (db) => db.select({ id: webhook.id, value: webhook.encryptedSecret }).from(webhook).where(isNotNull(webhook.encryptedSecret)),
    save: (db, id, value) => db.update(webhook).set({ encryptedSecret: value }).where(eq(webhook.id, id)),
  },
  {
    name: "private_link",
    load: (db) => db.select({ id: privateLink.id, value: privateLink.encryptedToken }).from(privateLink),
    save: (db, id, value) => db.update(privateLink).set({ encryptedToken: value }).where(eq(privateLink.id, id)),
  },
  {
    name: "booking",
    load: (db) => db.select({ id: booking.id, value: booking.pendingTokenSealed }).from(booking).where(isNotNull(booking.pendingTokenSealed)),
    save: (db, id, value) => db.update(booking).set({ pendingTokenSealed: value }).where(eq(booking.id, id)),
  },
  {
    // The booker's refund notice kept on an open checkout whose booking was deleted (0.20.0).
    name: "payment_refund_notice",
    load: (db) => db.select({ id: payment.id, value: payment.refundNoticeSealed }).from(payment).where(isNotNull(payment.refundNoticeSealed)),
    save: (db, id, value) => db.update(payment).set({ refundNoticeSealed: value }).where(eq(payment.id, id)),
  },
  {
    name: "booking_manage_token",
    load: (db) => db.select({ id: booking.id, value: booking.manageTokenSealed }).from(booking).where(isNotNull(booking.manageTokenSealed)),
    save: (db, id, value) => db.update(booking).set({ manageTokenSealed: value }).where(eq(booking.id, id)),
  },
  {
    name: "payment_settings_secret_key",
    aad: "payment_settings:secret_key",
    load: (db) => db.select({ id: paymentSettings.id, value: paymentSettings.secretKeySealed }).from(paymentSettings).then((rows) => rows.map((r) => ({ id: String(r.id), value: r.value }))),
    save: (db, _id, value) => db.update(paymentSettings).set({ secretKeySealed: value }).where(eq(paymentSettings.id, SETTINGS_ID)),
  },
  {
    name: "payment_settings_webhook_secret",
    aad: "payment_settings:webhook_secret",
    load: (db) => db.select({ id: paymentSettings.id, value: paymentSettings.webhookSecretSealed }).from(paymentSettings).then((rows) => rows.map((r) => ({ id: String(r.id), value: r.value }))),
    save: (db, _id, value) => db.update(paymentSettings).set({ webhookSecretSealed: value }).where(eq(paymentSettings.id, SETTINGS_ID)),
  },
];

export type RotationReport = Record<string, { checked: number; reencrypted: number; failed: string[] }>;

export async function rotateKeys(db: Database, cipher: Cipher): Promise<RotationReport> {
  const report: RotationReport = {};
  for (const target of TARGETS) {
    const rows = (await target.load(db)).filter((r): r is { id: string; value: string } => r.value !== null);
    let reencrypted = 0;
    const failed: string[] = [];
    for (const row of rows) {
      try {
        const aad = target.aad ?? row.id;
        if (!cipher.needsReencryption(row.value, aad)) continue;
        await target.save(db, row.id, cipher.encrypt(cipher.decrypt(row.value, aad), aad));
        reencrypted += 1;
      } catch (error) {
        // Readable with neither key (corrupt, or from another key): report it and go on.
        if (!(error instanceof DecryptionError)) throw error;
        failed.push(row.id);
      }
    }
    report[target.name] = { checked: rows.length, reencrypted, failed };
  }
  return report;
}
