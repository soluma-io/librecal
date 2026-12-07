import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { sessionActor } from "@/features/teams/server/actor";
import { webhookScopeChoices } from "@/features/webhooks/components/admin-calls";
import { WebhookPage } from "@/features/webhooks/components/webhook-page";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("integrations.webhook"))("newTitle") };
}

/** Administration / Integrations / New: a webhook of any scope. No scope is picked at first. */
export default async function NewWebhookPage() {
  const admin = await requireAdmin();
  const choices = await webhookScopeChoices(getDb(), sessionActor(admin));
  return <WebhookPage hook={null} choices={choices} allowPrivate={getEnv().WEBHOOK_ALLOW_PRIVATE} />;
}
