import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import { MenuButton } from "@/components/shell/menu-button";
import { cn } from "@/lib/cn";

/**
 * A configuration page (design-kit rule 13, Twenty's Settings layout): the path on the left of
 * the top bar, the title centred, centred icon tabs under it (ConfigTabs), and one centred column
 * of stacked sections that save on change. Lists and entity editors keep the usual top bar.
 */
export type Crumb = { label: string; href?: string };

/**
 * The top bar: three columns, the path (earlier crumbs link up, the last is the page), the title
 * centred without an icon (cut, with its full text as a tooltip), the page's actions at the end.
 * Below 1100 px the hamburger comes first (rule 7); below 600 px the path folds to a back arrow
 * to its parent, when the parent is a page.
 */
export function ConfigTopBar({ crumbs, title, actions }: { crumbs: Crumb[]; title: string; actions?: ReactNode }) {
  const t = useTranslations("ui.configPage");
  const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined;
  return (
    <header data-shell="top-bar" data-config-page className="sticky top-0 z-20 border-b border-border bg-background">
      <div
        data-shell="top-bar-row"
        className="grid h-[var(--shell-bar)] grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-x-2 px-3"
      >
        <div className="flex min-w-0 items-center gap-1">
          <MenuButton />
          {parent?.href && (
            <Link
              href={parent.href}
              aria-label={t("backTo", { name: parent.label })}
              className="-ml-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/60 medium:hidden pointer-coarse:size-11"
            >
              <ChevronLeft className="size-5" strokeWidth={1.75} aria-hidden />
            </Link>
          )}
          <nav aria-label={t("path")} className="hidden min-w-0 items-center gap-1.5 text-sm text-muted-foreground medium:flex">
            {crumbs.map((c, i) => (
              <Fragment key={`${c.label}-${i}`}>
                {i > 0 && <span aria-hidden>{"/"}</span>}
                {i === crumbs.length - 1 ? (
                  <span aria-current="page" className="truncate text-foreground">{c.label}</span>
                ) : c.href ? (
                  <Link href={c.href} className="truncate hover:text-foreground">{c.label}</Link>
                ) : (
                  <span className="truncate">{c.label}</span>
                )}
              </Fragment>
            ))}
          </nav>
        </div>
        <h1 title={title} className="truncate text-center text-sm font-semibold">{title}</h1>
        <div className="flex min-w-0 items-center justify-end gap-2">{actions}</div>
      </div>
    </header>
  );
}

/** The centred column: 760 at most, 24 at the top, 32 at the sides (16 on a phone), 80 at the bottom; sections 32 apart. */
export const CONFIG_COLUMN_CLASS = "mx-auto flex w-full max-w-[760px] min-w-0 flex-col gap-8 px-4 pt-6 pb-20 medium:px-8";

/** The top bar, the tabs (if more than one) and the column. */
export function ConfigPage({ crumbs, title, actions, tabs, children }: {
  crumbs: Crumb[]; title: string; actions?: ReactNode; tabs?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <ConfigTopBar crumbs={crumbs} title={title} actions={actions} />
      {tabs}
      <div className={CONFIG_COLUMN_CLASS}>{children}</div>
    </div>
  );
}

/** One section: a heading, a short description, then its control. No card and no divider. */
export function ConfigSection({ id, title, description, children, className }: {
  id: string; title: string; description?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-4", className)}>
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
