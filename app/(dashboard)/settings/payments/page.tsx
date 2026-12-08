import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { PaymentKeysSheet, PaymentsPage } from "@/features/payments/components/payments-page";
import { webhookEndpoint } from "@/features/payments/schemas";
import { paymentSettingsView } from "@/features/payments/server/config";
import { requireAdmin } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("payments"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Settings > Payments (PAY-001): the instance's Stripe account. Admins only. `?sheet=keys` opens the
 * sheet that saves the keys, unless they come from the server environment (then they are read-only).
 */
export default async function PaymentsSettingsPage({ searchParams }: PageProps<"/settings/payments">) {
  await requireAdmin();
  const params = await searchParams;
  const env = getEnv();
  // Uncached: the admin sees exactly what is in effect.
  const view = await paymentSettingsView(getDb(), env, cipherFromEnv(env));
  return (
    <>
      <PaymentsPage view={view} webhookUrl={webhookEndpoint(env.APP_URL)} />
      {one(params.sheet) === "keys" && view.source !== "env" && <PaymentKeysSheet connected={view.source !== null} />}
    </>
  );
}
