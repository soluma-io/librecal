import type { Metadata } from "next";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { getDb } from "@/db/client";
import { RevokeApp } from "@/features/api/components/revoke-app";
import { listConnectedApps } from "@/features/api/server/connect";
import { getProfile } from "@/features/settings/server/service";
import { SCOPE_LABELS } from "@/lib/api/keys";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { formatDateLong, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Connected apps" };

/** Apps that reach the account through the API (API-007, API-013), each with its own key. */
export default async function ConnectedAppsPage() {
  const user = await requireUser();
  const db = getDb();
  const now = requestTime();
  const [apps, profile] = await Promise.all([listConnectedApps(db, user.id, now), getProfile(db, user.id)]);
  const prefs = { locale: profile?.locale ?? "en", timeZone: profile?.timeZone ?? "UTC", hour12: profile?.timeFormat === 12 };
  const when = (d: Date) => `${formatDateLong(d.getTime(), prefs)}, ${formatTime(d.getTime(), prefs)}`;

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title="Connected apps" description="Apps you allowed to use your account, for example your mail. Disconnect one and its key stops working at once." />
      {apps.length === 0 ? (
        <Card className="gap-0 px-4 py-4 md:px-5 md:py-[18px]">
          <p className="text-sm text-muted-foreground">No apps are connected.</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-4">
          {apps.map((app) => (
            <li key={app.id}>
              <Card className="gap-3 px-4 py-4 md:px-5 md:py-[18px]" data-testid="connected-app">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <h2 className="text-base font-semibold">{app.name}</h2>
                    <p className="text-sm text-muted-foreground">
                      Connected {when(app.createdAt)}. {app.lastUsedAt ? `Last used ${when(app.lastUsedAt)}.` : "Not used yet."} Key {app.prefix}…
                    </p>
                  </div>
                  <RevokeApp keyId={app.id} name={app.name} />
                </div>
                <ul className="list-disc space-y-1 ps-5 text-sm">
                  {app.scopes.map((scope) => (
                    <li key={scope}>{SCOPE_LABELS[scope] ?? scope}</li>
                  ))}
                </ul>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
