import { getTranslations } from "next-intl/server";
import { AppTile } from "@/components/brand/logo";
import { assetUrl, type ResolvedSettings } from "@/features/instance/defaults";
import { cn } from "@/lib/cn";
import { DrawerLink } from "./drawer-link";
import { ProfilePicture } from "./profile-picture";

/** Who is signed in, for the picture in A1. */
export type PanelAccount = { name: string; image: string | null };

/**
 * A1: the app mark and name (to Home), and the person's 24 px picture on the right of the same 48 px row,
 * which opens their profile. No email, no menu: account and help live in Settings.
 */
export async function PanelHead({ account, settings }: { account: PanelAccount; settings: ResolvedSettings }) {
  const t = await getTranslations("shell.chrome");
  const { logo, logo_dark: logoDark } = settings.assets;
  const imgClass = "h-auto max-h-6 w-auto max-w-32 object-contain";
  return (
    <div data-shell="panel-head" className="flex h-[var(--shell-bar)] shrink-0 items-center gap-2 border-b border-sidebar-border px-[13px] group-data-[rail]/panel:wide:max-full:justify-center group-data-[rail]/panel:wide:max-full:px-0">
      <DrawerLink href="/home" aria-label={settings.appName} className="flex min-w-0 items-center gap-2.5 rounded-md text-[14px] font-semibold">
        {logo ? (
          <span className="group-data-[rail]/panel:wide:max-full:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element -- served from our own route, any size/format */}
            <img src={assetUrl(settings, "logo")} alt={""} className={logoDark ? `${imgClass} dark:hidden` : imgClass} />
            {logoDark && (
              // eslint-disable-next-line @next/next/no-img-element -- see above
              <img src={assetUrl(settings, "logo_dark")} alt={""} className={`${imgClass} hidden dark:block`} />
            )}
          </span>
        ) : null}
        <span className={cn(logo && "hidden group-data-[rail]/panel:wide:max-full:inline-flex")}>
          <AppTile />
        </span>
        {!logo && (
          <span className="truncate group-data-[rail]/panel:wide:max-full:hidden" aria-hidden>
            {settings.appName}
          </span>
        )}
      </DrawerLink>
      <DrawerLink
        href="/settings"
        aria-label={t("profile", { name: account.name })}
        title={account.name}
        className="ml-auto flex shrink-0 items-center justify-center rounded-full pointer-coarse:size-11 group-data-[rail]/panel:wide:max-full:hidden"
      >
        <ProfilePicture name={account.name} image={account.image} />
      </DrawerLink>
    </div>
  );
}
