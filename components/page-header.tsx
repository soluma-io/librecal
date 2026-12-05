import Link from "next/link";
import type { ReactNode } from "react";
import { MenuButton } from "@/components/shell/menu-button";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import type { NavIcon } from "@/features/dashboard/nav";
import { cn } from "@/lib/cn";

/**
 * The top bar: one 48 px row over the main view. It names the place with the panel item's own icon
 * and name, then any deeper level ("/ name"), a quiet status word, and at its end the actions:
 * the one that opens a sheet or saves, then a ⋮ for the rest. No link out of the app sits here.
 * Below 1100 px a hamburger comes first; below 600 px bar buttons show only their icons.
 */
export function PageHeader({ title, icon, crumbs, status, actions, description, className }: {
  title: ReactNode; icon?: NavIcon; crumbs?: { label: string; href?: string }[];
  status?: ReactNode; actions?: ReactNode;
  /** ceiling: kept so pages not yet on the system rules compile; shown under the bar until each page drops it (removed at release). */
  description?: ReactNode;
  className?: string;
}) {
  const Icon = icon ? NAV_ICONS[icon] : null;
  return (
    <header data-shell="top-bar" className={cn("sticky top-0 z-20 -mx-4 border-b border-border bg-background", className)}>
      <div data-shell="top-bar-row" className="flex h-[var(--shell-bar)] items-center gap-2 pr-3 pl-3 medium:pl-4">
        <MenuButton />
        {Icon && <Icon data-icon={icon} className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />}
        <h1 className="min-w-0 shrink truncate text-sm font-medium">{title}</h1>
        {crumbs?.map((c) => (
          <span key={c.label} className="hidden min-w-0 truncate medium:inline">
            <span className="text-muted-foreground">/ </span>{c.href ? <Link href={c.href}>{c.label}</Link> : c.label}
          </span>
        ))}
        {status && <span className="ml-1 hidden truncate text-xs text-muted-foreground medium:inline">{status}</span>}
        {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {description && !icon && <p className="px-4 pb-2 text-sm text-muted-foreground">{description}</p>}
    </header>
  );
}

/** A bar button's text: hidden visually below 600 px (the button keeps it as its name), shown above. */
export function BarLabel({ children }: { children: ReactNode }) {
  return <span className="max-medium:sr-only">{children}</span>;
}

/** The main view's body: 16 px padding, edge to edge. Reading forms put max-w-[46rem] on the body under the bars. */
export const PAGE_CLASS = "flex w-full min-w-0 flex-1 flex-col gap-4 px-4 pb-6";

/** Kept so pages compile until each one drops it; deleted at release. */
export const HEADER_BUTTON_CLASS = "";
