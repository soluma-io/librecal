import { getLocale, getTranslations } from "next-intl/server";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { getDb } from "@/db/client";
import { type ReachScope, settingsApps } from "../server/apps";

/** App, Scopes, Last used; a phone keeps App and Last used. */
const APP_GRID = "grid-cols-[minmax(0,1fr)_120px_0px] medium:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_150px_0px]";
/** Scope, the host it sends to. */
const HOOK_GRID = "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_0px]";
const WIDE = "max-medium:hidden";

/**
 * Settings > Apps, read only: the apps an admin installed that may act for the person (with when
 * each last did), then the webhooks whose scope covers their bookings, by scope and the host of
 * their address. Neither list links anywhere: only an admin changes them.
 */
export async function AppsTab({ userId, timeZone, hour12 }: { userId: string; timeZone: string; hour12: boolean }) {
  const t = await getTranslations("apps.settings");
  const locale = await getLocale();
  const { apps, webhooks } = await settingsApps(getDb(), userId);
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone, hour12 });
  const scopeText = (scope: ReachScope) =>
    scope.kind === "team" ? t("scope.team", { name: scope.name })
    : scope.kind === "eventType" ? t("scope.eventType", { title: scope.title })
    : t(`scope.${scope.kind}`);

  return (
    <>
      <ConfigSection id="apps-heading" title={t("appsTitle")} description={t("appsDescription")}>
        <ConfigTable
          label={t("appsTable")}
          grid={APP_GRID}
          columns={[
            { label: t("appColumns.name") },
            { label: t("appColumns.scopes"), className: WIDE },
            { label: t("appColumns.lastUsed") },
            { label: "" },
          ]}
          empty={apps.length ? undefined : t("appsEmpty")}
        >
          {apps.map((app) => {
            const scopes = app.scopes.join(", ");
            return (
              <ConfigTableRow key={app.id} grid={APP_GRID} data-testid="settings-app">
                <ConfigCell title={app.name}>{app.name}</ConfigCell>
                <ConfigCell title={scopes} className={`${WIDE} font-mono text-xs text-muted-foreground`}>
                  {scopes}
                </ConfigCell>
                <ConfigCell className="tabular-nums text-muted-foreground">{app.lastUsedAt ? when.format(app.lastUsedAt) : t("never")}</ConfigCell>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      </ConfigSection>
      <ConfigSection id="webhooks-heading" title={t("webhooksTitle")} description={t("webhooksDescription")}>
        <ConfigTable
          label={t("webhooksTable")}
          grid={HOOK_GRID}
          columns={[{ label: t("webhookColumns.scope") }, { label: t("webhookColumns.host") }, { label: "" }]}
          empty={webhooks.length ? undefined : t("webhooksEmpty")}
        >
          {webhooks.map((hook) => {
            const scope = scopeText(hook.scope);
            return (
              <ConfigTableRow key={hook.id} grid={HOOK_GRID} data-testid="settings-webhook">
                <ConfigCell title={scope}>{scope}</ConfigCell>
                <ConfigCell title={hook.host} className="font-mono text-xs text-muted-foreground">
                  {hook.host}
                </ConfigCell>
              </ConfigTableRow>
            );
          })}
        </ConfigTable>
      </ConfigSection>
      <p className="text-xs text-muted-foreground">{t("readOnly")}</p>
    </>
  );
}
