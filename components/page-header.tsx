import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import type { Crumb } from "@/components/config-page";
import { MenuButton } from "@/components/shell/menu-button";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import type { NavIcon } from "@/features/dashboard/nav";
import { cn } from "@/lib/cn";

/**
 * The top bar: one 48 px row over the main view. It names the place with the panel item's own icon
 * and name, then any deeper level ("/ name"), a quiet status word, and at its end the actions:
 * the one that opens a sheet or saves, then a ⋮ for the rest. No link out of the app sits here.
 * Below 1100 px a hamburger comes first; below 600 px bar buttons show only their icons, and the
 * deeper levels fold to a back arrow to the last one that is a page (as on configuration pages).
 *
 * A page below a configuration page (a team's schedule, event type or routing form) has no panel
 * place of its own: it takes a `path` instead of an icon. The path comes first, its earlier levels
 * linking up, and the page's own name is the title; on a phone the path folds to the back arrow.
 */
export function PageHeader({ title, titleHref, icon, crumbs, path, status, actions, description, className }: {
  title: ReactNode; icon?: NavIcon; crumbs?: Crumb[];
  /** The place's own list, when the page is below it ("Event types / Intro call"): the name links up. */
  titleHref?: string;
  /** The levels before the title, for a page below a configuration page. */
  path?: Crumb[];
  status?: ReactNode; actions?: ReactNode;
  /** ceiling: kept so pages not yet on the system rules compile; shown under the bar until each page drops it (removed at release). */
  description?: ReactNode;
  className?: string;
}) {
  const Icon = icon ? NAV_ICONS[icon] : null;
  const up = titleHref && crumbs?.length && typeof title === "string" ? [{ label: title, href: titleHref }] : [];
  const back = [...up, ...(path ?? []), ...(crumbs ?? [])].findLast((c) => c.href);
  return (
    <header data-shell="top-bar" className={cn("sticky top-0 z-20 -mx-4 border-b border-border bg-background", className)}>
      <div data-shell="top-bar-row" className="flex h-[var(--shell-bar)] items-center gap-2 pr-3 pl-3 medium:pl-4">
        <MenuButton />
        {back?.href && <BackLink href={back.href} name={back.label} />}
        {Icon && <Icon data-icon={icon} className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />}
        {path && path.length > 0 && <PathTrail path={path} />}
        <h1 className="min-w-0 shrink truncate text-[15px] font-semibold">
          {up.length > 0 ? <Link href={titleHref!} className="hover:underline underline-offset-4">{title}</Link> : title}
        </h1>
        {crumbs?.map((c, i) => (
          <span key={`${c.label}-${i}`} className="hidden min-w-0 truncate text-[15px] medium:inline">
            <span className="text-muted-foreground">{"/ "}</span>{c.href ? <Link href={c.href}>{c.label}</Link> : c.label}
          </span>
        ))}
        {status && <span className="ml-1 hidden truncate text-xs text-muted-foreground medium:inline">{status}</span>}
        {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {description && !icon && <p className="px-4 pb-2 text-sm text-muted-foreground">{description}</p>}
    </header>
  );
}

/** The levels before the title, each followed by "/"; hidden on a phone, where the back arrow stands for them. */
function PathTrail({ path }: { path: Crumb[] }) {
  const t = useTranslations("ui.configPage");
  return (
    <nav aria-label={t("path")} className="hidden min-w-0 shrink items-center gap-1.5 text-[15px] text-muted-foreground medium:flex">
      {path.map((c, i) => (
        <Fragment key={`${c.label}-${i}`}>
          {c.href ? (
            <Link href={c.href} className="truncate hover:text-foreground">{c.label}</Link>
          ) : (
            <span className="truncate">{c.label}</span>
          )}
          <span aria-hidden>{"/"}</span>
        </Fragment>
      ))}
    </nav>
  );
}

/** Where a page stands: a panel place (its icon and name, the page after it), or a path to the page. */
export type Place = { icon: NavIcon; title: string; href?: string; crumbs: Crumb[] } | { path: Crumb[] };

/**
 * PageHeader's naming props for the page `item` at `place`: at a panel place the item follows the
 * place's name; on a path the item is the title.
 */
export function headerFor(place: Place, item: string): { icon?: NavIcon; title: string; titleHref?: string; crumbs?: Crumb[]; path?: Crumb[] } {
  if ("path" in place) return { path: place.path, title: item };
  return { icon: place.icon, title: place.title, ...(place.href && { titleHref: place.href }), crumbs: [...place.crumbs, { label: item }] };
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

/** The main view's body: 16 px padding, edge to edge. Reading forms put max-w-[46rem] on the body under the bars. */
export const PAGE_CLASS = "flex w-full min-w-0 flex-1 flex-col gap-4 px-4 pb-6";

/**
 * Holds an editor's SaveFooter as the last thing in a PAGE_CLASS body: it has no box of its own,
 * so the footer pins to the foot of the whole body, and it lines the footer's edges up with the
 * body's 16 px sides at every width (the footer itself is made for the 32 px sides of a
 * configuration column) and its foot with the body's.
 */
export const PAGE_FOOTER_CLASS =
  "contents medium:[&>[data-shell=save-footer]]:-mx-4 medium:[&>[data-shell=save-footer]]:px-4 [&>[data-shell=save-footer]]:-mb-6";
