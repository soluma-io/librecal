import type { Metadata } from "next";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { getDb } from "@/db/client";
import { RevokeApp } from "@/features/api/components/revoke-app";
import { listConnectedApps } from "@/features/api/server/connect";
import { getProfile } from "@/features/settings/server/service";
import { SCOPE_LABELS } from "@/lib/api/keys";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { cn } from "@/lib/cn";
import { formatDateLong, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Connected apps" };

/** App, connected, last used, key, what it may do, the row's ⋮. */
const GRID = "grid grid-cols-[minmax(0,1fr)_28px] items-center gap-3 px-2 medium:grid-cols-[minmax(0,1fr)_140px_140px_120px_minmax(0,1fr)_28px]";

/** Apps that reach the account through the API (API-007, API-013), each with its own key. */
export default async function ConnectedAppsPage() {
  const user = await requireUser();
  const db = getDb();
  const now = requestTime();
  const [apps, profile] = await Promise.all([listConnectedApps(db, user.id, now), getProfile(db, user.id)]);
  const prefs = { locale: profile?.locale ?? "en", timeZone: profile?.timeZone ?? "UTC", hour12: profile?.timeFormat === 12 };
  const day = (d: Date) => formatDateLong(d.getTime(), prefs);
  const when = (d: Date) => `${day(d)}, ${formatTime(d.getTime(), prefs)}`;

  return (
    <div className={PAGE_CLASS}>
      <PageHeader icon="apps" title="Connected apps" />
      {apps.length === 0 ? (
        <p className="text-sm text-muted-foreground">No apps are connected.</p>
      ) : (
        <section aria-label="Connected apps" className="flex flex-col">
          <div className={cn(GRID, "h-8 border-y border-border text-xs font-medium text-muted-foreground")}>
            <span>App</span>
            <span className="max-medium:hidden">Connected</span>
            <span className="max-medium:hidden">Last used</span>
            <span className="max-medium:hidden">Key</span>
            <span className="max-medium:hidden">What it may do</span>
            <span />
          </div>
          {apps.map((app) => (
            <div key={app.id} data-testid="connected-app" className={cn(GRID, "min-h-12 border-b border-border py-1.5 text-sm")}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{app.name}</span>
                <span className="truncate text-xs text-muted-foreground medium:hidden">
                  Connected {when(app.createdAt)}. {app.lastUsedAt ? `Last used ${when(app.lastUsedAt)}.` : "Not used yet."}
                </span>
                <span className="text-xs text-muted-foreground medium:hidden">{app.scopes.map((scope) => SCOPE_LABELS[scope] ?? scope).join(", ")}</span>
              </span>
              <span className="text-xs text-muted-foreground max-medium:hidden">{when(app.createdAt)}</span>
              <span className="text-xs text-muted-foreground max-medium:hidden">{app.lastUsedAt ? when(app.lastUsedAt) : "Not used yet"}</span>
              <span className="font-mono text-xs text-muted-foreground max-medium:hidden">{app.prefix}…</span>
              <span className="truncate text-xs text-muted-foreground max-medium:hidden" title={app.scopes.map((s) => SCOPE_LABELS[s] ?? s).join(", ")}>
                {app.scopes.map((scope) => SCOPE_LABELS[scope] ?? scope).join(", ")}
              </span>
              <span>
                <RevokeApp keyId={app.id} name={app.name} />
              </span>
            </div>
          ))}
        </section>
      )}
      <p className="text-xs text-muted-foreground">Apps ask on their own consent page (Allow or Deny); disconnecting here ends their key.</p>
    </div>
  );
}
