import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { AppsTab } from "@/features/apps/components/apps-tab";
import { IntegrationsPage } from "@/features/apps/components/integrations-page";
import { dateTimeIn, viewerPrefs } from "@/features/apps/components/viewer-time";
import { listApps } from "@/features/apps/server/service";
import { sessionActor } from "@/features/teams/server/actor";
import { adminWebhookOverview } from "@/features/webhooks/server/overview";
import { parseWebhookFilter, webhookScopeChoices } from "@/features/webhooks/server/service";
import { WebhooksTab } from "@/features/webhooks/components/webhooks-tab";
import { requireUser } from "@/lib/auth/session";
import { AppsTab as PersonalIntegrations } from "@/features/settings/components/apps-tab";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { getProfile } from "@/features/settings/server/service";
import { requestTime } from "@/lib/clock";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("integrations"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Settings > Integrations, one home for webhooks and apps. An admin manages them: tab Webhooks
 * (every webhook with its scope, filtered by `?scope=`, e.g. `scope=team:<id>`) and tab Apps. Anyone
 * else reads the apps that may act for them and the webhooks that receive their bookings.
 */
export default async function IntegrationsSettingsPage({ searchParams }: PageProps<"/settings/integrations">) {
  const admin = await requireUser();
  if (admin.role !== "admin") {
    const profile = await getProfile(getDb(), admin.id);
    return (
      <SettingsFrame>
        <PersonalIntegrations userId={admin.id} timeZone={profile?.timeZone ?? "UTC"} hour12={profile?.timeFormat === 12} />
      </SettingsFrame>
    );
  }
  const params = await searchParams;
  const db = getDb();
  const now = requestTime();
  const actor = sessionActor(admin);
  const filter = parseWebhookFilter(one(params.scope));
  // Every webhook: the tab filters by `?scope=` itself, so its chips can count each kind. A filter
  // on one team, person or event type no webhook has is named from the Scope field's choices.
  const [overview, apps, prefs, choices] = await Promise.all([
    adminWebhookOverview(db, actor, null, now),
    listApps(db),
    viewerPrefs(db, admin.id),
    filter?.id ? webhookScopeChoices(db, actor) : undefined,
  ]);
  return (
    <IntegrationsPage
      webhooks={
        <WebhooksTab
          hooks={overview.webhooks}
          latest={overview.latestByWebhook}
          filter={filter}
          choices={choices}
          query={one(params.q)?.slice(0, 100)}
          now={now}
        />
      }
      apps={<AppsTab apps={apps} when={dateTimeIn(prefs)} />}
    />
  );
}
