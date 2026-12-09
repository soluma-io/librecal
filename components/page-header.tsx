"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { MenuButton } from "@/components/shell/menu-button";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import { placeAt } from "@/features/dashboard/nav";
import { cn } from "@/lib/cn";

/** A level below the place in the top bar ("Event types / Intro call"); the last one is the page itself. */
export type Crumb = { label: string; href?: string };

/**
 * The top bar (layout standard B), the same on every page of the app: one 48 px row over the main view.
 * On its left the place this page belongs to, with the icon and name of the sidebar row it lights up
 * (inside Settings: the Settings section), both taken from the address so they can never disagree with
 * the sidebar; then the levels below the place ("/ Intro call"), and a quiet status word. On its right
 * the page's actions: the one primary action ("+ <object>") first, then ⋮ for the rest. Below 1024 px a
 * menu button comes first; below 600 px the levels fold to a back arrow to the last one that is a page,
 * the title shows the page's own level (the item: "Working hours", not "Availability"; the place's
 * name stays the heading's text for assistive technology and the back arrow names it), and bar
 * buttons show only their icons.
 */
export function PageHeader({ crumbs = [], placeHref, status, actions, className }: {
  crumbs?: Crumb[];
  /** Where the place's name leads on a page below it, when not to the place itself (an app: Integrations' Apps tab). */
  placeHref?: string;
  status?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const pathname = usePathname();
  const place = placeAt(pathname);
  const appText = useTranslations("shell.nav");
  const settingsText = useTranslations("settings.nav.sections");
  const Icon = place ? NAV_ICONS[place.icon] : null;
  const name = !place ? "" : place.in === "app" ? appText(place.key) : settingsText(place.key);
  const up = crumbs.length > 0 && place ? [{ label: name, href: placeHref ?? place.href }] : [];
  const back = [...up, ...crumbs.slice(0, -1)].findLast((c) => c.href);
  return (
    <header data-shell="top-bar" className={cn("sticky top-0 z-20 shrink-0 border-b border-border bg-background", className)}>
      <div data-shell="top-bar-row" className="flex h-[var(--shell-bar)] items-center gap-2 pr-3 pl-3 medium:pl-4">
        <MenuButton />
        {back?.href && <BackLink href={back.href} name={back.label} />}
        {Icon && <Icon data-icon={place!.icon} className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />}
        <h1 data-shell="title" className={cn("min-w-0 shrink truncate text-[15px] font-semibold", up.length > 0 && "max-medium:sr-only")}>
          {up.length > 0 ? <Link href={up[0].href} className="underline-offset-4 hover:underline">{name}</Link> : name}
        </h1>
        {crumbs.map((c, i) => (
          <span key={`${c.label}-${i}`} data-shell="crumb" className="hidden min-w-0 truncate text-[15px] medium:inline">
            <span className="text-muted-foreground">{"/ "}</span>
            {c.href && i < crumbs.length - 1 ? <Link href={c.href} className="hover:underline underline-offset-4">{c.label}</Link> : c.label}
          </span>
        ))}
        {up.length > 0 && (
          <span data-shell="phone-title" className="min-w-0 shrink truncate text-[15px] font-semibold medium:hidden">
            {crumbs.at(-1)!.label}
          </span>
        )}
        {status && <span className="ml-1 hidden truncate text-xs text-muted-foreground medium:inline">{status}</span>}
        {actions && <div data-shell="top-bar-actions" className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** The phone's way up: an arrow to the last level that is a page, named "Back to <name>". */
function BackLink({ href, name }: { href: string; name: string }) {
  const t = useTranslations("ui.configPage");
  return (
    <Link
      href={href}
      aria-label={t("backTo", { name })}
      className="-ml-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/60 medium:hidden pointer-coarse:size-11"
    >
      <ChevronLeft className="size-5" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** A bar button's text: hidden visually below 600 px (the button keeps it as its name), shown above. */
export function BarLabel({ children }: { children: ReactNode }) {
  return <span data-bar-label className="max-medium:sr-only">{children}</span>;
}
