import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { PaymentKeysSheet, PaymentsPage } from "@/features/payments/components/payments-page";
import { webhookEndpoint } from "@/features/payments/schemas";
import { paymentSettingsView } from "@/features/payments/server/config";
import { paymentsToReview } from "@/features/payments/server/review";
import { requireAdmin } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { organizationAppUrl } from "@/lib/tenant/origin";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("payments"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Settings > Payments (PAY-001): the instance's Stripe account. Admins only. `?sheet=keys` opens the
 * sheet that saves the keys, unless they come from the server environment (then they are read-only).
 * Payments Stripe charged at another amount than the price are listed to review.
 */
export default async function PaymentsSettingsPage({ searchParams }: PageProps<"/settings/payments">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const env = getEnv();
  const db = getDb();
  // Uncached: the admin sees exactly what is in effect.
  const [view, review, locale] = await Promise.all([paymentSettingsView(db, env, cipherFromEnv(env)), paymentsToReview(db), getLocale()]);
  const prefs = { locale, timeZone: admin.timeZone ?? "UTC", hour12: admin.timeFormat === 12 };
  return (
    <>
      <PaymentsPage view={view} webhookUrl={webhookEndpoint(await organizationAppUrl())} review={review} prefs={prefs} />
      {one(params.sheet) === "keys" && view.source !== "env" && <PaymentKeysSheet connected={view.source !== null} />}
    </>
  );
}
