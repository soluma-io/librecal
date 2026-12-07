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
 * The top bar (layout standard B): 48 px, the place's name on the left at 15 px semibold, earlier
 * levels before it as links ("Settings / Users / Ana Ruiz"), the page's actions at the end ("+ <object>",
 * then ⋮). Below 1024 px the menu button comes first; below 600 px the path folds to a back arrow to
 * its parent, when the parent is a page.
 */
export function ConfigTopBar({ crumbs, title, actions }: { crumbs: Crumb[]; title: string; actions?: ReactNode }) {
  const t = useTranslations("ui.configPage");
  const earlier = crumbs.slice(0, -1);
  const parent = earlier.findLast((c) => c.href);
  return (
    <header data-shell="top-bar" data-config-page className="sticky top-0 z-20 border-b border-border bg-background">
      <div data-shell="top-bar-row" className="flex h-[var(--shell-bar)] items-center gap-2 px-3 medium:pl-4">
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
        {earlier.length > 0 && (
          <nav aria-label={t("path")} className="hidden min-w-0 shrink items-center gap-1.5 text-[15px] text-muted-foreground medium:flex">
            {earlier.map((c, i) => (
              <Fragment key={`${c.label}-${i}`}>
                {c.href ? <Link href={c.href} className="truncate hover:text-foreground">{c.label}</Link> : <span className="truncate">{c.label}</span>}
                <span aria-hidden>{"/"}</span>
              </Fragment>
            ))}
          </nav>
        )}
        <h1 title={title} className="min-w-0 truncate text-[15px] font-semibold">{title}</h1>
        {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** The centred column: 760 at most, 24 at the top, 32 at the sides (16 on a phone), 80 at the bottom; sections 32 apart. */
export const CONFIG_COLUMN_CLASS = "mx-auto flex w-full max-w-[760px] min-w-0 flex-col gap-8 px-4 pt-6 pb-20 medium:px-8";

/** The top bar, the tabs (if more than one) and the column. */
export function ConfigPage({ crumbs, title, actions, tabs, footer, children }: {
  crumbs: Crumb[]; title: string; actions?: ReactNode; tabs?: ReactNode;
  /** An editor's SaveFooter (Save is never in the top bar), pinned to the foot of the column. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <ConfigTopBar crumbs={crumbs} title={title} actions={actions} />
      {tabs}
      <div className={cn(CONFIG_COLUMN_CLASS, footer && "flex-1 pb-0")}>
        {children}
        {footer && <div className="contents">{footer}</div>}
      </div>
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
