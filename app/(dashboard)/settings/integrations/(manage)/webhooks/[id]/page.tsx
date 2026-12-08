import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { viewerPrefs } from "@/features/apps/components/viewer-time";
import { sessionActor } from "@/features/teams/server/actor";
import { adminGetWebhook, adminListDeliveries, webhookScopeChoices } from "@/features/webhooks/server/service";
import { WebhookDeliveries } from "@/features/webhooks/components/webhook-deliveries";
import { WebhookPage } from "@/features/webhooks/components/webhook-page";
import { requireAdmin } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

/** How many deliveries the log shows. */
const LOG_SIZE = 50;

export async function generateMetadata({ params }: PageProps<"/settings/integrations/webhooks/[id]">): Promise<Metadata> {
  const admin = await requireAdmin();
  const hook = await adminGetWebhook(getDb(), cipherFromEnv(getEnv()), sessionActor(admin), (await params).id);
  return {
    title: hook ? hook.url.replace(/^https?:\/\//, "") : (await getTranslations("integrations.webhooks"))("title"),
  };
}

/** Administration / Integrations / <address>: one webhook, its scope, filters, secret and delivery log. */
export default async function WebhookAdminPage({
  params,
  searchParams,
}: PageProps<"/settings/integrations/webhooks/[id]">) {
  const admin = await requireAdmin();
  const actor = sessionActor(admin);
  const { id } = await params;
  const db = getDb();
  const env = getEnv();
  const hook = await adminGetWebhook(db, cipherFromEnv(env), actor, id);
  if (!hook) notFound();
  const show = (await searchParams).show === "failed" ? "failed" : "all";
  const [choices, deliveries, prefs] = await Promise.all([
    webhookScopeChoices(db, actor),
    adminListDeliveries(db, actor, hook.id, LOG_SIZE),
    viewerPrefs(db, admin.id),
  ]);
  return (
    <WebhookPage
      hook={{ id: hook.id, url: hook.url, triggers: hook.triggers, active: hook.active, scope: hook.scope }}
      choices={choices}
      allowPrivate={env.WEBHOOK_ALLOW_PRIVATE}
      deliveries={
        <WebhookDeliveries
          url={hook.url}
          deliveries={deliveries}
          show={show}
          now={requestTime()}
          prefs={prefs}
          baseHref={`/settings/integrations/webhooks/${hook.id}`}
        />
      }
    />
  );
}
