import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { AppsTab } from "@/features/apps/components/apps-tab";
import { IntegrationsPage } from "@/features/apps/components/integrations-page";
import { dateTimeIn, viewerPrefs } from "@/features/apps/components/viewer-time";
import { listApps } from "@/features/apps/server/service";
import { DelegationSheet } from "@/features/delegation/components/delegation-sheet";
import { DELEGATIONS_HREF, DelegationsTab } from "@/features/delegation/components/delegations-tab";
import { listDelegations } from "@/features/delegation/server/service";
import { sessionActor } from "@/features/teams/server/actor";
import { adminWebhookOverview } from "@/features/webhooks/server/overview";
import { parseWebhookFilter, webhookScopeChoices } from "@/features/webhooks/server/service";
import { WebhooksTab } from "@/features/webhooks/components/webhooks-tab";
import { requireUser } from "@/lib/auth/session";
import { AppsTab as PersonalIntegrations } from "@/features/settings/components/apps-tab";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { getProfile } from "@/features/settings/server/service";
import { requestTime } from "@/lib/clock";
import type { Locale } from "@/lib/i18n/config";
import { translateServerText } from "@/lib/i18n/server-text";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/integrations/google";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("integrations"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Settings > Integrations, one home for webhooks, apps and organization calendars. An admin manages
 * them: tab Webhooks (every webhook with its scope, filtered by `?scope=`, e.g. `scope=team:<id>`),
 * tab Apps, and tab Calendars (the delegations, INT-020; `?tab=calendars&sheet=new|<id>` opens one
 * in the side panel). Anyone else reads the apps that may act for them and the webhooks that
 * receive their bookings.
 */
export default async function IntegrationsSettingsPage({ searchParams }: PageProps<"/settings/integrations">) {
  const admin = await requireUser();
  if (admin.role !== "admin") {
    const profile = await getProfile(getDb(), admin.id);
    return (
      <SettingsFrame kind="list">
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
  const [overview, apps, prefs, choices, delegations, locale] = await Promise.all([
    adminWebhookOverview(db, actor, null, now),
    listApps(db),
    viewerPrefs(db, admin.id),
    filter?.id ? webhookScopeChoices(db, actor) : undefined,
    listDelegations(db, { id: admin.id, role: admin.role ?? "user" }),
    getLocale() as Promise<Locale>,
  ]);
  const when = dateTimeIn(prefs);
  const text = (english: string) => translateServerText(english, locale);
  const sheet = one(params.sheet);
  const open = sheet && sheet !== "new" ? delegations.find((d) => d.id === sheet) : undefined;
  return (
    <>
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
        apps={<AppsTab apps={apps} when={when} />}
        calendars={<DelegationsTab delegations={delegations} when={when} text={text} />}
      />
      {(sheet === "new" || open) && (
        <DelegationSheet
          key={open?.id ?? "new"}
          delegation={
            open
              ? {
                  id: open.id,
                  provider: open.provider,
                  domain: open.domain,
                  clientLabel: open.clientLabel,
                  enabled: open.enabled,
                  people: open.people,
                  failing: open.failing,
                  lastChecked: open.lastCheckedAt ? when(open.lastCheckedAt) : null,
                  lastError: open.lastError,
                }
              : null
          }
          googleScopes={GOOGLE_CALENDAR_SCOPES}
          closeHref={DELEGATIONS_HREF}
        />
      )}
    </>
  );
}
