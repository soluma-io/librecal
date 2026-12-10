import { and, eq, isNotNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { booking, credential, delegationCredential, oidcProvider, payment, paymentSettings, privateLink, smtpOverride, teamInviteLink, webhook } from "@/db/schema";
import { SMTP_OVERRIDE_AAD } from "@/features/mail/server/smtp-override";
import { type Cipher, DecryptionError } from "./encryption";

/**
 * Key rotation (NFR-007): re-encrypts every value at rest that is still under
 * ENCRYPTION_KEY_PREVIOUS with ENCRYPTION_KEY, or that was sealed before values carried their
 * organization (0.29 and earlier; ADR-0023). Each column uses its row id as associated data,
 * except an organization's payment keys, which are bound to their column; every value is also
 * bound to the organization of its row. Runs as the owner, across every organization.
 * Idempotent: values already under the current key and bound to their organization are skipped,
 * so it can be re-run after an interruption. Queued job payloads (emails, booking jobs) are short-lived and not rewritten —
 * keep the previous key configured until the queue has drained (minutes).
 */

type Row = { id: string; organizationId: string; value: string | null };
type Target = {
  name: string;
  load: (db: Database) => Promise<Row[]>;
  save: (db: Database, row: { id: string; organizationId: string }, value: string) => Promise<unknown>;
  /** Associated data when it isn't the row id. */
  aad?: string | ((id: string) => string);
};

const TARGETS: readonly Target[] = [
  {
    name: "credential",
    load: (db) => db.select({ id: credential.id, organizationId: credential.organizationId, value: credential.encryptedPayload }).from(credential).where(isNotNull(credential.encryptedPayload)),
    save: (db, row, value) => db.update(credential).set({ encryptedPayload: value }).where(and(eq(credential.organizationId, row.organizationId), eq(credential.id, row.id))),
  },
  {
    // INT-020: a delegation's service account key or app secret.
    name: "delegation_credential",
    load: (db) => db.select({ id: delegationCredential.id, organizationId: delegationCredential.organizationId, value: delegationCredential.encryptedPayload }).from(delegationCredential),
    save: (db, row, value) => db.update(delegationCredential).set({ encryptedPayload: value }).where(and(eq(delegationCredential.organizationId, row.organizationId), eq(delegationCredential.id, row.id))),
  },
  {
    name: "webhook",
    load: (db) => db.select({ id: webhook.id, organizationId: webhook.organizationId, value: webhook.encryptedSecret }).from(webhook).where(isNotNull(webhook.encryptedSecret)),
    save: (db, row, value) => db.update(webhook).set({ encryptedSecret: value }).where(and(eq(webhook.organizationId, row.organizationId), eq(webhook.id, row.id))),
  },
  {
    name: "webhook_headers",
    load: (db) => db.select({ id: webhook.id, organizationId: webhook.organizationId, value: webhook.customHeadersSealed }).from(webhook).where(isNotNull(webhook.customHeadersSealed)),
    save: (db, row, value) => db.update(webhook).set({ customHeadersSealed: value }).where(and(eq(webhook.organizationId, row.organizationId), eq(webhook.id, row.id))),
  },
  {
    name: "team_invite_link",
    aad: (id) => `team-invite-link:${id}`,
    load: (db) => db.select({ id: teamInviteLink.id, organizationId: teamInviteLink.organizationId, value: teamInviteLink.encryptedToken }).from(teamInviteLink),
    save: (db, row, value) => db.update(teamInviteLink).set({ encryptedToken: value }).where(and(eq(teamInviteLink.organizationId, row.organizationId), eq(teamInviteLink.id, row.id))),
  },
  {
    name: "private_link",
    load: (db) => db.select({ id: privateLink.id, organizationId: privateLink.organizationId, value: privateLink.encryptedToken }).from(privateLink),
    save: (db, row, value) => db.update(privateLink).set({ encryptedToken: value }).where(and(eq(privateLink.organizationId, row.organizationId), eq(privateLink.id, row.id))),
  },
  {
    name: "booking",
    load: (db) => db.select({ id: booking.id, organizationId: booking.organizationId, value: booking.pendingTokenSealed }).from(booking).where(isNotNull(booking.pendingTokenSealed)),
    save: (db, row, value) => db.update(booking).set({ pendingTokenSealed: value }).where(and(eq(booking.organizationId, row.organizationId), eq(booking.id, row.id))),
  },
  {
    // The booker's refund notice kept on an open checkout whose booking was deleted (0.20.0).
    name: "payment_refund_notice",
    load: (db) => db.select({ id: payment.id, organizationId: payment.organizationId, value: payment.refundNoticeSealed }).from(payment).where(isNotNull(payment.refundNoticeSealed)),
    save: (db, row, value) => db.update(payment).set({ refundNoticeSealed: value }).where(and(eq(payment.organizationId, row.organizationId), eq(payment.id, row.id))),
  },
  {
    name: "booking_manage_token",
    load: (db) => db.select({ id: booking.id, organizationId: booking.organizationId, value: booking.manageTokenSealed }).from(booking).where(isNotNull(booking.manageTokenSealed)),
    save: (db, row, value) => db.update(booking).set({ manageTokenSealed: value }).where(and(eq(booking.organizationId, row.organizationId), eq(booking.id, row.id))),
  },
  {
    name: "payment_settings_secret_key",
    aad: "payment_settings:secret_key",
    load: (db) => db.select({ id: paymentSettings.organizationId, organizationId: paymentSettings.organizationId, value: paymentSettings.secretKeySealed }).from(paymentSettings),
    save: (db, row, value) => db.update(paymentSettings).set({ secretKeySealed: value }).where(eq(paymentSettings.organizationId, row.organizationId)),
  },
  {
    name: "payment_settings_webhook_secret",
    aad: "payment_settings:webhook_secret",
    load: (db) => db.select({ id: paymentSettings.organizationId, organizationId: paymentSettings.organizationId, value: paymentSettings.webhookSecretSealed }).from(paymentSettings),
    save: (db, row, value) => db.update(paymentSettings).set({ webhookSecretSealed: value }).where(eq(paymentSettings.organizationId, row.organizationId)),
  },
  {
    // An organization's identity provider (ADR-0023, Stage 4).
    name: "oidc_provider_secret",
    aad: "oidc_provider:client_secret",
    load: (db) => db.select({ id: oidcProvider.organizationId, organizationId: oidcProvider.organizationId, value: oidcProvider.clientSecretSealed }).from(oidcProvider),
    save: (db, row, value) => db.update(oidcProvider).set({ clientSecretSealed: value }).where(eq(oidcProvider.organizationId, row.organizationId)),
  },
  {
    // An organization's own SMTP server (`cli set-smtp`).
    name: "smtp_override",
    aad: SMTP_OVERRIDE_AAD,
    load: (db) => db.select({ id: smtpOverride.organizationId, organizationId: smtpOverride.organizationId, value: smtpOverride.settingsSealed }).from(smtpOverride),
    save: (db, row, value) => db.update(smtpOverride).set({ settingsSealed: value }).where(eq(smtpOverride.organizationId, row.organizationId)),
  },
];

export type RotationReport = Record<string, { checked: number; reencrypted: number; failed: string[] }>;

export async function rotateKeys(db: Database, cipher: Cipher): Promise<RotationReport> {
  const report: RotationReport = {};
  for (const target of TARGETS) {
    const rows = (await target.load(db)).filter((r): r is Row & { value: string } => r.value !== null);
    let reencrypted = 0;
    const failed: string[] = [];
    for (const row of rows) {
      try {
        const aad = typeof target.aad === "function" ? target.aad(row.id) : (target.aad ?? row.id);
        const bound = cipher.forOrganization(row.organizationId);
        if (!bound.needsReencryption(row.value, aad)) continue;
        await target.save(db, row, bound.encrypt(bound.decrypt(row.value, aad), aad));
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
