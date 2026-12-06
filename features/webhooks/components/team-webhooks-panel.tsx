import { getLocale, getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { getProfile } from "@/features/settings/server/service";
import { requestTime } from "@/lib/clock";
import { teamWebhookOverview } from "../server/overview";
import { DeliveryLog, deliveryRows } from "./delivery-log";
import { WebhookList } from "./webhook-list";
import { scopeActions, type WebhookScopeView } from "./webhook-scope";
import { WebhookSheet } from "./webhook-sheet";

/**
 * Webhooks of a team (API-001), for admins: the same list, deliveries and sheet as the personal
 * page, scoped to the team. Fires for bookings of the team's event types and of managed copies of
 * its templates, and for the team's routing forms. Loads its own data through the admin-checked
 * overview, so the team page drops it onto its Webhooks tab as is. The team page's top bar owns
 * "+ New webhook" (it links to `?webhook=new` on the tab); `webhook` is that page's parameter.
 */
export async function TeamWebhooksPanel({
  teamId,
  userId,
  webhook,
  basePath = `/teams/${teamId}?tab=webhooks`,
}: {
  teamId: string;
  userId: string;
  /** The `webhook` query parameter: a hook's id, or "new". */
  webhook?: string;
  /** The tab's own address, where the sheet closes to and a hook's link starts. */
  basePath?: string;
}) {
  const db = getDb();
  const now = requestTime();
  const [overview, profile] = await Promise.all([teamWebhookOverview(db, userId, teamId, now), getProfile(db, userId)]);
  const [t, say, locale] = await Promise.all([getTranslations("automation.webhooks"), getTranslations("automation.webhooks.text"), getLocale()]);
  const prefs = { locale, timeZone: profile?.timeZone ?? "UTC", hour12: profile?.timeFormat === 12 };
  const scope: WebhookScopeView = { kind: "team", teamId };
  const open = webhook === "new" ? "new" : overview.webhooks.find((h) => h.id === webhook);
  const join = basePath.includes("?") ? "&" : "?";
  return (
    <>
      <section aria-label={t("list.label")} className="flex flex-col gap-1">
        <h2 className="flex h-8 items-center gap-1.5 text-xs font-medium text-muted-foreground">
          {t("title")} <span className="tabular-nums">{overview.webhooks.length}</span>
        </h2>
        <WebhookList
          hooks={overview.webhooks}
          latestByWebhook={overview.latestByWebhook}
          now={now}
          scope={scope}
          hrefFor={(id) => `${basePath}${join}webhook=${id}`}
          currentId={open && open !== "new" ? open.id : undefined}
          emptyText={t("team.empty")}
        />
      </section>
      <section aria-label={t("team.recent")} className="flex flex-col gap-1">
        <h2 className="flex h-8 items-center gap-1.5 text-xs font-medium text-muted-foreground">{t("team.recent")}</h2>
        <DeliveryLog rows={deliveryRows(overview, now, prefs, "all", say)} redeliver={scopeActions(scope).redeliver} emptyText={t("emptyDeliveries")} />
      </section>
      {open && <WebhookSheet key={open === "new" ? "new" : open.id} hook={open === "new" ? null : open} scope={scope} closeHref={basePath} />}
    </>
  );
}
