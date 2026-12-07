import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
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
 */
export function PageHeader({ title, icon, crumbs, status, actions, description, className }: {
  title: ReactNode; icon?: NavIcon; crumbs?: { label: string; href?: string }[];
  status?: ReactNode; actions?: ReactNode;
  /** ceiling: kept so pages not yet on the system rules compile; shown under the bar until each page drops it (removed at release). */
  description?: ReactNode;
  className?: string;
}) {
  const Icon = icon ? NAV_ICONS[icon] : null;
  const back = crumbs?.findLast((c) => c.href);
  return (
    <header data-shell="top-bar" className={cn("sticky top-0 z-20 -mx-4 border-b border-border bg-background", className)}>
      <div data-shell="top-bar-row" className="flex h-[var(--shell-bar)] items-center gap-2 pr-3 pl-3 medium:pl-4">
        <MenuButton />
        {back?.href && <BackLink href={back.href} name={back.label} />}
        {Icon && <Icon data-icon={icon} className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />}
        <h1 className="min-w-0 shrink truncate text-sm font-medium">{title}</h1>
        {crumbs?.map((c, i) => (
          <span key={`${c.label}-${i}`} className="hidden min-w-0 truncate medium:inline">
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
