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
import { requireAdmin } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("integrations"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Administration / Integrations: tab Webhooks (every webhook with its scope, filtered by
 * `?scope=`, e.g. `scope=team:<id>`) and tab Apps (the installed apps). Admins only.
 */
export default async function IntegrationsAdminPage({ searchParams }: PageProps<"/admin/integrations">) {
  const admin = await requireAdmin();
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
