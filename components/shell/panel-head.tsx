import Link from "next/link";
import { AppTile } from "@/components/brand/logo";
import { getDb } from "@/db/client";
import { AccountMenu, type AccountMenuProps } from "@/features/dashboard/components/shell-controls";
import { assetUrl } from "@/features/instance/defaults";
import { getInstanceSettings } from "@/features/instance/server/service";

/** The panel's head: the entity block. The app on the left, its account menu on the right. */
export async function PanelHead({ account }: { account: AccountMenuProps }) {
  const settings = await getInstanceSettings(getDb());
  const { logo, logo_dark: logoDark } = settings.assets;
  const imgClass = "h-auto max-h-6 w-auto max-w-32 object-contain";
  return (
    <div data-shell="panel-head" className="flex h-[var(--shell-bar)] shrink-0 items-center gap-2 border-b border-sidebar-border px-3">
      <Link href="/dashboard" aria-label={settings.appName} className="flex shrink-0 items-center gap-2.5 rounded-md text-sm font-semibold">
        {logo ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- served from our own route, any size/format */}
            <img src={assetUrl(settings, "logo")} alt="" className={logoDark ? `${imgClass} dark:hidden` : imgClass} />
            {logoDark && (
              // eslint-disable-next-line @next/next/no-img-element -- see above
              <img src={assetUrl(settings, "logo_dark")} alt="" className={`${imgClass} hidden dark:block`} />
            )}
          </>
        ) : (
          <>
            <AppTile />
            <span className="max-w-28 truncate" aria-hidden>
              {settings.appName}
            </span>
          </>
        )}
      </Link>
      <AccountMenu {...account} />
    </div>
  );
}
