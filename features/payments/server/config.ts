import { eq } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { paymentSettings } from "@/db/schema";
import { DEFAULT_ORGANIZATION_ID } from "@/db/schema/organization";
import { currentOrganization } from "@/db/tenant";
import type { Cipher } from "@/lib/crypto/encryption";
import type { Env } from "@/lib/env";
import type { FetchLike } from "@/lib/integrations/types";
import { stripe } from "@/lib/payments/stripe";
import type { PaymentAdapter, PaymentContext } from "@/lib/payments/types";

/**
 * Where an organization's payment account comes from (PAY-001, ADR-0023): the keys its
 * administrator saved, sealed with the encryption key and bound to the organization. STRIPE_SECRET_KEY
 * and STRIPE_WEBHOOK_SECRET in the environment belong to the `default` organization alone and win
 * over its saved keys; on a server with several organizations no other one ever gets them. Never
 * logged, never sent to the browser.
 *
 * Each function works for the organization it is given, else the current one (`runAsTenant`'s or
 * the request's). The row is picked by its organization as well as by row-level security, so a
 * connection that is not under it (the owner's, on a server with one organization) still reads
 * only that organization's keys.
 */

export type PaymentConfig = {
  adapter: PaymentAdapter;
  source: "env" | "settings";
  secretKey: string;
  webhookSecret: string;
  mode: "test" | "live" | null;
  apiBase?: string;
};

type EnvPart = Pick<Env, "STRIPE_SECRET_KEY" | "STRIPE_WEBHOOK_SECRET" | "STRIPE_API_BASE">;

const AAD_SECRET = "payment_settings:secret_key";
const AAD_WEBHOOK = "payment_settings:webhook_secret";

type EnvKeys = Pick<EnvPart, "STRIPE_SECRET_KEY" | "STRIPE_WEBHOOK_SECRET">;

/** The environment's keys when they are `organizationId`'s: only `default` has them. */
function envKeysOf(env: EnvKeys, organizationId: string | undefined): { secretKey: string; webhookSecret: string } | null {
  if (organizationId !== DEFAULT_ORGANIZATION_ID || !env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return null;
  return { secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET };
}

/** Whether `organizationId` (else the current organization) takes its keys from the environment. */
export async function envKeysApply(env: EnvKeys, organizationId?: string): Promise<boolean> {
  return envKeysOf(env, await organizationOr(organizationId)) !== null;
}

const organizationOr = async (organizationId?: string) => organizationId ?? (await currentOrganization());

const savedRow = (db: Database | Tx, organizationId: string) =>
  db.select().from(paymentSettings).where(eq(paymentSettings.organizationId, organizationId)).limit(1);

export async function loadPaymentConfig(db: Database | Tx, env: EnvPart, cipher: Cipher, organizationId?: string): Promise<PaymentConfig | null> {
  const org = await organizationOr(organizationId);
  if (!org) return null;
  const fromEnv = envKeysOf(env, org);
  if (fromEnv) return { adapter: stripe, source: "env", ...fromEnv, mode: stripe.keyMode(fromEnv.secretKey), apiBase: env.STRIPE_API_BASE };
  const [row] = await savedRow(db, org);
  if (!row?.secretKeySealed || !row.webhookSecretSealed) return null;
  const sealer = cipher.forOrganization(org);
  const secretKey = sealer.decrypt(row.secretKeySealed, AAD_SECRET);
  return {
    adapter: stripe,
    source: "settings",
    secretKey,
    webhookSecret: sealer.decrypt(row.webhookSecretSealed, AAD_WEBHOOK),
    mode: stripe.keyMode(secretKey),
    apiBase: env.STRIPE_API_BASE,
  };
}

/** Plain fetch with a timeout: the provider's API is fixed (or the operator's STRIPE_API_BASE), not user input. */
export const paymentFetch: FetchLike = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });

export function paymentContext(config: PaymentConfig, fetch: FetchLike): PaymentContext {
  return { secretKey: config.secretKey, fetch, apiBase: config.apiBase };
}

/** What Administration shows: never the keys themselves, only their last characters. */
export type PaymentSettingsView = {
  source: "env" | "settings" | null;
  mode: "test" | "live" | null;
  secretKeyHint: string | null;
  webhookSecretHint: string | null;
};

const hint = (secret: string) => `…${secret.slice(-4)}`;

export async function paymentSettingsView(db: Database, env: EnvPart, cipher: Cipher, organizationId?: string): Promise<PaymentSettingsView> {
  const config = await loadPaymentConfig(db, env, cipher, organizationId);
  if (!config) return { source: null, mode: null, secretKeyHint: null, webhookSecretHint: null };
  return { source: config.source, mode: config.mode, secretKeyHint: hint(config.secretKey), webhookSecretHint: hint(config.webhookSecret) };
}

export async function savePaymentSettings(
  db: Database,
  cipher: Cipher,
  input: { secretKey: string; webhookSecret: string },
  adminId: string,
  organizationId?: string,
): Promise<void> {
  const org = await requireOrganizationOr(organizationId);
  const sealer = cipher.forOrganization(org);
  const values = {
    provider: "stripe" as const,
    secretKeySealed: sealer.encrypt(input.secretKey, AAD_SECRET),
    webhookSecretSealed: sealer.encrypt(input.webhookSecret, AAD_WEBHOOK),
    updatedAt: new Date(),
    updatedBy: adminId,
  };
  await db
    .insert(paymentSettings)
    .values({ ...values, organizationId: org })
    .onConflictDoUpdate({ target: paymentSettings.organizationId, set: values });
}

export async function clearPaymentSettings(db: Database, adminId: string, organizationId?: string): Promise<void> {
  const org = await requireOrganizationOr(organizationId);
  await db
    .update(paymentSettings)
    .set({ secretKeySealed: null, webhookSecretSealed: null, updatedAt: new Date(), updatedBy: adminId })
    .where(eq(paymentSettings.organizationId, org));
}

async function requireOrganizationOr(organizationId?: string): Promise<string> {
  const org = await organizationOr(organizationId);
  if (!org) throw new Error("Payment settings need an organization, and none is set (runAsTenant or a request host).");
  return org;
}

/** True when bookers can be asked to pay: the editor and the booking page check it. */
export async function paymentsAvailable(db: Database | Tx, env: EnvPart, organizationId?: string): Promise<boolean> {
  const org = await organizationOr(organizationId);
  if (!org) return false;
  if (envKeysOf(env, org)) return true;
  const [row] = await savedRow(db, org);
  return Boolean(row?.secretKeySealed && row.webhookSecretSealed);
}
