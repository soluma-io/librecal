import { eq } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { paymentSettings } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import type { Env } from "@/lib/env";
import type { FetchLike } from "@/lib/integrations/types";
import { stripe } from "@/lib/payments/stripe";
import type { PaymentAdapter, PaymentContext } from "@/lib/payments/types";

/**
 * Where the instance's payment account comes from (PAY-001): STRIPE_SECRET_KEY and
 * STRIPE_WEBHOOK_SECRET in the environment win; otherwise the keys an administrator saved, sealed
 * with the encryption key. Never logged, never sent to the browser.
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

export async function loadPaymentConfig(db: Database | Tx, env: EnvPart, cipher: Cipher): Promise<PaymentConfig | null> {
  if (env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET) {
    return {
      adapter: stripe,
      source: "env",
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      mode: stripe.keyMode(env.STRIPE_SECRET_KEY),
      apiBase: env.STRIPE_API_BASE,
    };
  }
  const [row] = await db.select().from(paymentSettings).where(eq(paymentSettings.id, 1));
  if (!row?.secretKeySealed || !row.webhookSecretSealed) return null;
  const secretKey = cipher.decrypt(row.secretKeySealed, AAD_SECRET);
  return {
    adapter: stripe,
    source: "settings",
    secretKey,
    webhookSecret: cipher.decrypt(row.webhookSecretSealed, AAD_WEBHOOK),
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

export async function paymentSettingsView(db: Database, env: EnvPart, cipher: Cipher): Promise<PaymentSettingsView> {
  const config = await loadPaymentConfig(db, env, cipher);
  if (!config) return { source: null, mode: null, secretKeyHint: null, webhookSecretHint: null };
  return { source: config.source, mode: config.mode, secretKeyHint: hint(config.secretKey), webhookSecretHint: hint(config.webhookSecret) };
}

export async function savePaymentSettings(
  db: Database,
  cipher: Cipher,
  input: { secretKey: string; webhookSecret: string },
  adminId: string,
): Promise<void> {
  const values = {
    id: 1,
    provider: "stripe" as const,
    secretKeySealed: cipher.encrypt(input.secretKey, AAD_SECRET),
    webhookSecretSealed: cipher.encrypt(input.webhookSecret, AAD_WEBHOOK),
    updatedAt: new Date(),
    updatedBy: adminId,
  };
  await db.insert(paymentSettings).values(values).onConflictDoUpdate({ target: [paymentSettings.organizationId, paymentSettings.id], set: values });
}

export async function clearPaymentSettings(db: Database, adminId: string): Promise<void> {
  await db
    .update(paymentSettings)
    .set({ secretKeySealed: null, webhookSecretSealed: null, updatedAt: new Date(), updatedBy: adminId })
    .where(eq(paymentSettings.id, 1));
}

/** True when bookers can be asked to pay: the editor and the booking page check it. */
export async function paymentsAvailable(db: Database | Tx, env: EnvPart): Promise<boolean> {
  if (env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET) return true;
  const [row] = await db.select({ key: paymentSettings.secretKeySealed, hook: paymentSettings.webhookSecretSealed }).from(paymentSettings).where(eq(paymentSettings.id, 1));
  return Boolean(row?.key && row.hook);
}
