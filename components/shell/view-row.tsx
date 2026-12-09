"use client";

import { ChevronDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { type ReactNode, useRef } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SCROLL_MORE_ROW_CLASS, ScrollArrows, useScrollEdges } from "./scroll-more";
import { splitTabs, useCurrentTabInView, useTabFit } from "./use-tab-fit";

/** A 40 px line across the main view, under the top bar (PageFrame's `tabs`). */
const LINE_CLASS = "flex h-[var(--shell-row)] shrink-0 items-center border-b border-border bg-background";

/**
 * The 40 px row under the top bar: the page's views at the start (`children`, usually a `ViewTabs`), and at the end
 * the controls the page really has (`end`: filter, sort, options, search, or a quiet note). The end slot stays pinned
 * while the start scrolls sideways, as one, on a phone. Controls in the end slot style themselves; a bare string is
 * drawn as a quiet note.
 */
export function ViewRow({ children, end }: { children?: ReactNode; end?: ReactNode }) {
  const startRef = useRef<HTMLDivElement>(null);
  const more = useScrollEdges(startRef);
  return (
    // The row spans the main view; its contents reach the content's right edge (PageFrame's --row-max).
    <div data-shell="view-row" className={`sticky top-[calc(var(--shell-bar)+1px)] z-10 pr-4 pl-2 ${LINE_CLASS}`}>
      <div className="flex h-full w-full max-w-(--row-max) min-w-0 items-center gap-2">
        {/* On a phone the start scrolls; an edge that hides tabs fades under a chevron, so a tab past it reads as "more", not as cut. */}
        <div className="relative flex h-full min-w-0 flex-1">
          <div
            ref={startRef}
            data-shell="view-row-start"
            className={`flex h-full w-full min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] ${SCROLL_MORE_ROW_CLASS}`}
          >
            {children}
          </div>
          <ScrollArrows edges={more} scroller={startRef} />
        </div>
        {end && (
          <div data-shell="view-row-end" className="flex h-full shrink-0 items-center gap-1 whitespace-nowrap">
            {typeof end === "string" ? <span className="text-xs text-muted-foreground">{end}</span> : end}
          </div>
        )}
      </div>
    </div>
  );
}

export type ViewTab = { label: string; href: string; count?: number; current: boolean; icon?: ReactNode };

const TAB_CLASS =
  "flex h-full shrink-0 items-center gap-1.5 px-2 text-sm whitespace-nowrap text-muted-foreground outline-offset-[-2px] hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-1px_0_var(--foreground)]";

function TabBody({ tab }: { tab: ViewTab }) {
  return (
    <>
      {tab.icon && (
        <span aria-hidden className="flex shrink-0 [&>svg]:size-4">
          {tab.icon}
        </span>
      )}
      {tab.label}
      {tab.count !== undefined && tab.count > 0 && <span className="text-xs text-muted-foreground tabular-nums">{tab.count}</span>}
    </>
  );
}

/**
 * Tabs as links: the view is in the address. Each has an optional icon (a node, so a server page can pass one) and a
 * count after the word; the current one is in the primary ink, underlined on the row's line. From 600 px up the tabs
 * take the room the end slot leaves, and those that do not fit fold into "+N More", the picked one kept. On a phone
 * they keep their own width and scroll with the rest of the row's start. One tab: no tabs.
 */
export function ViewTabs({ label, tabs }: { label: string; tabs: ViewTab[] }) {
  const t = useTranslations("ui.viewRow");
  const boxRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const fit = useTabFit(boxRef, measureRef, tabs.length, { key: tabs.map((x) => `${x.label}\u0000${x.count ?? ""}`).join("\u0001") });
  useCurrentTabInView(boxRef, tabs.findIndex((x) => x.current));

  if (tabs.length < 2) return null;

  const { shown, folded } = splitTabs(tabs, fit, tabs.findIndex((x) => x.current));
  return (
    <nav
      ref={boxRef}
      aria-label={label}
      className="relative flex h-full flex-none items-stretch gap-1 medium:min-w-0 medium:flex-1 medium:overflow-x-auto medium:[scrollbar-width:none]"
    >
      {shown.map((tab) => (
        <Link key={tab.href} href={tab.href} scroll={false} aria-current={tab.current ? "page" : undefined} className={TAB_CLASS}>
          <TabBody tab={tab} />
        </Link>
      ))}
      {folded.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger className={TAB_CLASS}>
            {t("more", { count: folded.length })}
            <ChevronDown className="size-3.5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {folded.map((tab) => (
              <DropdownMenuItem key={tab.href} asChild>
                <Link href={tab.href} scroll={false}>
                  <TabBody tab={tab} />
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {/* Every tab at its own width, out of sight, for the fold above. */}
      <div ref={measureRef} aria-hidden className="pointer-events-none invisible absolute top-0 left-0 flex h-0 w-0 overflow-hidden">
        {tabs.map((tab) => (
          <span key={tab.href} className={TAB_CLASS}>
            <TabBody tab={tab} />
          </span>
        ))}
      </div>
    </nav>
  );
}

export type ViewChip = { id: string; name: string; value: string; clearHref: string };

/** The quiet 24 px text buttons of the chips line ("+ Add filter", Reset), for a page's own add control to match. */
export const VIEW_CHIPS_ACTION_CLASS =
  "flex h-6 shrink-0 items-center gap-1 rounded-md px-2 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground";

/**
 * The second line, 40 high and sticky under the view row, for the filters in use: each chip reads "Name: value" with
 * an X that clears it, then the page's own add control (`add`, e.g. "+ Add filter", only when it has one), and Reset
 * at the line's end. Drawn only while a filter is applied, so it never shows empty.
 */
export function ViewChips({ chips, resetHref, add }: { chips: ViewChip[]; resetHref: string; add?: ReactNode }) {
  const t = useTranslations("ui.viewRow");
  if (chips.length === 0) return null;
  return (
    <div
      data-shell="view-chips"
      className={`sticky top-[calc(var(--shell-bar)+1px+var(--shell-row))] z-10 gap-1.5 overflow-x-auto px-4 text-sm [scrollbar-width:none] ${LINE_CLASS}`}
    >
      {chips.map((chip) => (
        <span key={chip.id} data-shell="view-chip" className="flex h-6 shrink-0 items-center gap-1 rounded-md bg-muted pr-1 pl-2 whitespace-nowrap">
          {`${chip.name}: ${chip.value}`}
          <Link
            href={chip.clearHref}
            scroll={false}
            aria-label={t("clear", { name: chip.name })}
            className="flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3" aria-hidden />
          </Link>
        </span>
      ))}
      {add}
      <Link href={resetHref} scroll={false} className={`ml-auto ${VIEW_CHIPS_ACTION_CLASS}`}>
        {t("reset")}
      </Link>
    </div>
  );
}
