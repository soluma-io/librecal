import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { viewerPrefs } from "@/features/apps/components/viewer-time";
import { findWebhook, scopeNames, webhookDeliveries } from "@/features/webhooks/components/admin-calls";
import { WebhookDeliveries } from "@/features/webhooks/components/webhook-deliveries";
import { WebhookPage } from "@/features/webhooks/components/webhook-page";
import { type ScopeT, scopeText } from "@/features/webhooks/components/webhook-scope";
import { requireAdmin } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";

export async function generateMetadata({ params }: PageProps<"/admin/integrations/webhooks/[id]">): Promise<Metadata> {
  const hook = await findWebhook(getDb(), (await params).id);
  return {
    title: hook ? hook.url.replace(/^https?:\/\//, "") : (await getTranslations("integrations.webhooks"))("title"),
  };
}

/** Administration / Integrations / <address>: one webhook, its filters, secret and delivery log. */
export default async function WebhookAdminPage({
  params,
  searchParams,
}: PageProps<"/admin/integrations/webhooks/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const db = getDb();
  const hook = await findWebhook(db, id);
  if (!hook) notFound();
  const show = (await searchParams).show === "failed" ? "failed" : "all";
  const [names, deliveries, prefs, t] = await Promise.all([
    scopeNames(db, [hook.scope]),
    webhookDeliveries(db, hook.id),
    viewerPrefs(db, admin.id),
    getTranslations("integrations.webhooks.scope"),
  ]);
  const scopeT: ScopeT = (key, values) => t(key, values);
  return (
    <WebhookPage
      hook={{
        id: hook.id,
        url: hook.url,
        triggers: hook.triggers,
        active: hook.active,
        scope: scopeText(hook.scope, names, scopeT),
      }}
      allowPrivate={getEnv().WEBHOOK_ALLOW_PRIVATE}
      deliveries={
        <WebhookDeliveries
          url={hook.url}
          deliveries={deliveries}
          show={show}
          now={requestTime()}
          prefs={prefs}
          baseHref={`/admin/integrations/webhooks/${hook.id}`}
        />
      }
    />
  );
}
