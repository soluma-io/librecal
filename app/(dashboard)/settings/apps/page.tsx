import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { getDb } from "@/db/client";
import { RevokeApp } from "@/features/api/components/revoke-app";
import { scopeLabel } from "@/features/api/components/scopes";
import { listConnectedApps } from "@/features/api/server/connect";
import { getProfile } from "@/features/settings/server/service";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { cn } from "@/lib/cn";
import { formatDateLong, formatTime } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.meta");
  return { title: t("connectedApps") };
}

/** App, connected, last used, key, what it may do, the row's ⋮. */
const GRID = "grid grid-cols-[minmax(0,1fr)_28px] items-center gap-3 px-2 medium:grid-cols-[minmax(0,1fr)_140px_140px_120px_minmax(0,1fr)_28px]";

/** Apps that reach the account through the API (API-007, API-013), each with its own key. */
export default async function ConnectedAppsPage() {
  const t = await getTranslations("settings.apps");
  const ts = await getTranslations("settings.scopes");
  const user = await requireUser();
  const db = getDb();
  const now = requestTime();
  const [apps, profile] = await Promise.all([listConnectedApps(db, user.id, now), getProfile(db, user.id)]);
  const prefs = { locale: await getLocale(), timeZone: profile?.timeZone ?? "UTC", hour12: profile?.timeFormat === 12 };
  const day = (d: Date) => formatDateLong(d.getTime(), prefs);
  const scopes = (list: readonly string[]) => list.map((scope) => scopeLabel(ts, scope)).join(", ");
  const when = (d: Date) => `${day(d)}, ${formatTime(d.getTime(), prefs)}`;

  return (
    <div className={PAGE_CLASS}>
      <PageHeader icon="apps" title={t("title")} />
      {apps.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <section aria-label={t("aria")} className="flex flex-col">
          <div className={cn(GRID, "h-8 border-y border-border text-xs font-medium text-muted-foreground")}>
            <span>{t("columns.app")}</span>
            <span className="max-medium:hidden">{t("columns.connected")}</span>
            <span className="max-medium:hidden">{t("columns.lastUsed")}</span>
            <span className="max-medium:hidden">{t("columns.key")}</span>
            <span className="max-medium:hidden">{t("columns.mayDo")}</span>
            <span />
          </div>
          {apps.map((app) => (
            <div key={app.id} data-testid="connected-app" className={cn(GRID, "min-h-12 border-b border-border py-1.5 text-sm")}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{app.name}</span>
                <span className="truncate text-xs text-muted-foreground medium:hidden">
                  {app.lastUsedAt
                    ? t("connectedLastUsed", { connected: when(app.createdAt), lastUsed: when(app.lastUsedAt) })
                    : t("connectedNeverUsed", { connected: when(app.createdAt) })}
                </span>
                <span className="text-xs text-muted-foreground medium:hidden">{scopes(app.scopes)}</span>
              </span>
              <span className="text-xs text-muted-foreground max-medium:hidden">{when(app.createdAt)}</span>
              <span className="text-xs text-muted-foreground max-medium:hidden">{app.lastUsedAt ? when(app.lastUsedAt) : t("notUsedYet")}</span>
              <span className="font-mono text-xs text-muted-foreground max-medium:hidden">{app.prefix}…</span>
              <span className="truncate text-xs text-muted-foreground max-medium:hidden" title={scopes(app.scopes)}>
                {scopes(app.scopes)}
              </span>
              <span>
                <RevokeApp keyId={app.id} name={app.name} />
              </span>
            </div>
          ))}
        </section>
      )}
      <p className="text-xs text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
