import Link from "next/link";
import type { ReactNode } from "react";

/** The 40 px row under the top bar: tabs, filters and search; a quiet line at its end. Scrolls sideways on phones. */
export function ViewRow({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div data-shell="view-row" className="sticky top-[calc(var(--shell-bar)+1px)] z-10 -mx-4 flex h-[var(--shell-row)] items-center gap-2 overflow-x-auto border-b border-border bg-background px-4">
      {children}
      {end && <span className="ml-auto shrink-0 text-xs whitespace-nowrap text-muted-foreground">{end}</span>}
    </div>
  );
}

/** Tabs as links: the view is in the URL. The current one on the accent; counts muted after the label. */
export function ViewTabs({ label, tabs }: { label: string; tabs: { label: string; href: string; count?: number; current: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex shrink-0 items-center gap-1">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} scroll={false} aria-current={t.current ? "page" : undefined}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-accent/60 aria-[current=page]:bg-accent aria-[current=page]:font-medium">
          {t.label}{t.count !== undefined && <span className="text-muted-foreground tabular-nums">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
