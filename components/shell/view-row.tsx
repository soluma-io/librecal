"use client";

import { ChevronDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { type ReactNode, useRef } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { splitTabs, useTabFit } from "./use-tab-fit";

/**
 * The 40 px row under the top bar: the page's views at the start (`children`, usually a `ViewTabs`), and at the end
 * the controls the page really has (`end`: filter, sort, options, search, or a quiet note). The end slot stays pinned
 * while the start scrolls sideways on a phone.
 */
export function ViewRow({ children, end }: { children?: ReactNode; end?: ReactNode }) {
  return (
    <div
      data-shell="view-row"
      className="sticky top-[calc(var(--shell-bar)+1px)] z-10 -mx-4 flex h-[var(--shell-row)] items-center gap-2 border-b border-border bg-background px-4"
    >
      <div className="flex h-full min-w-0 flex-1 items-center gap-2 overflow-x-auto">{children}</div>
      {end && (
        <div data-shell="view-row-end" className="flex h-full shrink-0 items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
          {end}
        </div>
      )}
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
      {tab.count !== undefined && tab.count > 0 && <span className="text-muted-foreground tabular-nums">{tab.count}</span>}
    </>
  );
}

/**
 * Tabs as links: the view is in the address. Each has an optional icon (a node, so a server page can pass one) and a
 * count after the word; the current one is in the primary ink, underlined on the row's line. From 600 px up, tabs
 * that do not fit fold into "+N More", the picked one kept; on a phone they scroll. One tab: no tabs.
 */
export function ViewTabs({ label, tabs }: { label: string; tabs: ViewTab[] }) {
  const t = useTranslations("ui.viewRow");
  const boxRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const fit = useTabFit(boxRef, measureRef, tabs.length);

  if (tabs.length < 2) return null;

  const { shown, folded } = splitTabs(tabs, fit, tabs.findIndex((x) => x.current));
  return (
    <nav ref={boxRef} aria-label={label} className="relative flex h-full min-w-0 flex-1 items-stretch gap-1 overflow-x-auto">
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

/**
 * The second line, 32 high, for filters in use: each chip reads "Name: value" with an X that clears it, then
 * "Clear all". Drawn only while a filter is applied, so it never shows empty.
 */
export function ViewChips({ chips, clearAllHref }: { chips: ViewChip[]; clearAllHref: string }) {
  const t = useTranslations("ui.viewRow");
  if (chips.length === 0) return null;
  return (
    <div data-shell="view-chips" className="-mx-4 flex h-8 items-center gap-2 overflow-x-auto border-b border-border px-4 text-xs">
      {chips.map((chip) => (
        <span key={chip.id} className="flex h-6 shrink-0 items-center gap-1 rounded-full border border-border bg-muted/50 pr-1 pl-2.5 whitespace-nowrap">
          <span className="text-muted-foreground">{chip.name}:</span>
          {chip.value}
          <Link
            href={chip.clearHref}
            scroll={false}
            aria-label={t("clear", { name: chip.name })}
            className="flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3" aria-hidden />
          </Link>
        </span>
      ))}
      <Link href={clearAllHref} scroll={false} className="shrink-0 px-1 whitespace-nowrap text-muted-foreground hover:text-foreground">
        {t("clearAll")}
      </Link>
    </div>
  );
}
