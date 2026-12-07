"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { AppTile } from "@/components/brand/logo";
import { useShell } from "@/components/shell/shell-provider";
import { assetUrl, type ResolvedSettings } from "@/features/instance/defaults";
import { cn } from "@/lib/cn";

/** Who is signed in, for the picture in A1. */
export type PanelAccount = { name: string; image: string | null };

/** The person's picture, else their initials on a round tile. */
export function ProfilePicture({ name, image, className }: { name: string; image: string | null; className?: string }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element -- a provider's avatar URL, any host
    return <img src={image} alt={""} className={cn("size-6 shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full bg-[#1C1B17] text-[10px] font-semibold text-white dark:bg-[#F7F0E6] dark:text-[#1C1B17]", className)}>
      {letters}
    </span>
  );
}

/**
 * A1: the app mark and name (to Home), and the person's 24 px picture on the right of the same 48 px row,
 * which opens their profile. No email, no menu: account and help live in Settings.
 */
export function PanelHead({ account, settings }: { account: PanelAccount; settings: ResolvedSettings }) {
  const t = useTranslations("shell.chrome");
  const { setNavOpen } = useShell();
  const { logo, logo_dark: logoDark } = settings.assets;
  const imgClass = "h-auto max-h-6 w-auto max-w-32 object-contain";
  return (
    <div data-shell="panel-head" className="flex h-[var(--shell-bar)] shrink-0 items-center gap-2 border-b border-sidebar-border px-[13px] group-data-[rail]/panel:wide:max-full:justify-center group-data-[rail]/panel:wide:max-full:px-0">
      <Link href="/home" aria-label={settings.appName} onClick={() => setNavOpen(false)} className="flex min-w-0 items-center gap-2.5 rounded-md text-[14px] font-semibold">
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
      </Link>
      <Link
        href="/settings"
        aria-label={t("profile", { name: account.name })}
        title={account.name}
        onClick={() => setNavOpen(false)}
        className="ml-auto flex shrink-0 items-center justify-center rounded-full pointer-coarse:size-11 group-data-[rail]/panel:wide:max-full:hidden"
      >
        <ProfilePicture name={account.name} image={account.image} />
      </Link>
    </div>
  );
}
