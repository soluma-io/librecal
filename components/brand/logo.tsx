import { Calendar, CalendarCheck } from "lucide-react";
import Link from "next/link";
import { getDb } from "@/db/client";
import { assetUrl } from "@/features/instance/defaults";
import { getInstanceSettings } from "@/features/instance/server/service";
import { cn } from "@/lib/cn";

/**
 * Uploaded logos are expected cropped tight to the artwork, with the page adding the space around
 * them. They fit a box as tall as the built-in mark (30px) and at most 128px wide: a square mark
 * gets the full height, while a long wordmark (6:1, say) comes out about 20px tall instead of
 * filling the header row.
 */
const LOGO_FIT = "h-auto max-h-[30px] w-auto max-w-32 object-contain";

/** The built-in app mark: a 24 px ink tile with the calendar glyph in the mark colour. */
export function AppTile({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-md bg-tile", className)}>
      <CalendarCheck className="size-3.5 text-mark" strokeWidth={2.2} />
    </span>
  );
}

/**
 * The instance logo (ADM-011): the uploaded image (with its dark-mode variant when there is
 * one), else the built-in mark next to the app name.
 */
export async function BrandLogo({ href, className }: { href: string; className?: string }) {
  const settings = await getInstanceSettings(getDb());
  const { logo, logo_dark: logoDark } = settings.assets;
  return (
    <Link href={href} className={cn("flex items-center gap-2.5 rounded-md text-[15px] font-semibold tracking-[-0.01em]", className)}>
      {logo ? (
        // The row stays 30px tall whatever the image's proportions (and before it has loaded).
        <span className="flex h-[30px] items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- served from our own route, any size/format */}
          <img src={assetUrl(settings, "logo")} alt={settings.appName} className={cn(LOGO_FIT, logoDark && "dark:hidden")} />
          {logoDark && (
            // eslint-disable-next-line @next/next/no-img-element -- see above
            <img src={assetUrl(settings, "logo_dark")} alt={settings.appName} className={cn(LOGO_FIT, "hidden dark:block")} />
          )}
        </span>
      ) : (
        <>
          <span className="flex size-[30px] items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Calendar className="size-4" aria-hidden />
          </span>
          {settings.appName}
        </>
      )}
    </Link>
  );
}
