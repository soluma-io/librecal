"use client";

import { ChevronDown, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname, useSearchParams } from "next/navigation";
import { type MouseEvent, useLayoutEffect, useRef, useState } from "react";
import { InvalidMark } from "@/components/section-layout";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type ConfigTab<T extends string = string> = { id: T; label: string; icon: LucideIcon; invalid?: boolean };

/**
 * The tab picked in the address (`?tab=`); the first tab when none is named. Each tab is its own
 * address: reload and back keep it.
 */
export function useConfigTab<T extends string>(tabs: readonly ConfigTab<T>[]): T {
  const asked = useSearchParams().get("tab");
  return tabs.find((t) => t.id === asked)?.id ?? tabs[0].id;
}

const TAB_CLASS =
  "flex h-full shrink-0 items-center gap-1.5 px-2 text-sm whitespace-nowrap text-muted-foreground outline-offset-[-2px] hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-1px_0_var(--foreground)]";
const MORE_WIDTH = 96;

/**
 * Centred icon tabs under the top bar (rule 13), 40 high with a line at its foot. Switching tabs
 * changes the address without a trip to the server, so what is typed in the page stays. Tabs that
 * do not fit fold into "+N More"; on a phone the row scrolls sideways instead. One tab: no row.
 */
export function ConfigTabs<T extends string>({ label, tabs, current }: { label: string; tabs: readonly ConfigTab<T>[]; current: T }) {
  const t = useTranslations("ui.configTabs");
  const pathname = usePathname();
  const params = useSearchParams();
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(tabs.length);

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;
    const update = () => {
      if (!window.matchMedia("(min-width: 37.5rem)").matches) return setFit(tabs.length);
      const widths = [...measure.children].map((c) => (c as HTMLElement).offsetWidth + 4);
      const room = row.clientWidth - 24;
      if (widths.reduce((a, b) => a + b, 0) <= room) return setFit(tabs.length);
      let used = MORE_WIDTH;
      let n = 0;
      while (n < widths.length && used + widths[n] <= room) used += widths[n++];
      setFit(Math.max(1, n));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    return () => observer.disconnect();
  }, [tabs.length]);

  if (tabs.length < 2) return null;

  const href = (id: T) => {
    const next = new URLSearchParams(params);
    if (id === tabs[0].id) next.delete("tab");
    else next.set("tab", id);
    const query = next.toString();
    return query ? `${pathname}?${query}` : pathname;
  };
  const pick = (id: T) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    window.history.pushState(null, "", href(id));
  };

  // The picked tab always shows: it takes the last visible place when it would fold away.
  let shown = tabs.slice(0, fit);
  const currentIndex = tabs.findIndex((t) => t.id === current);
  if (currentIndex >= fit) shown = [...tabs.slice(0, fit - 1), tabs[currentIndex]];
  const folded = tabs.filter((t) => !shown.includes(t));

  const tab = (t: ConfigTab<T>, props: Record<string, unknown> = {}) => {
    const Icon = t.icon;
    return (
      <a key={t.id} href={href(t.id)} onClick={pick(t.id)} aria-current={t.id === current ? "page" : undefined} className={TAB_CLASS} {...props}>
        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        {t.label}
        {t.invalid && <InvalidMark />}
      </a>
    );
  };

  return (
    <div
      ref={rowRef}
      data-shell="view-row"
      className="sticky top-[calc(var(--shell-bar)+1px)] z-10 flex h-[var(--shell-row)] shrink-0 overflow-x-auto border-b border-border bg-background px-2 medium:px-3"
    >
      <nav aria-label={label} className="flex h-full items-stretch gap-1 medium:mx-auto">
        {shown.map((t) => tab(t))}
        {folded.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger className={TAB_CLASS}>
              {t("more", { count: folded.length })}
              <ChevronDown className="size-3.5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {folded.map((t) => (
                <DropdownMenuItem key={t.id} asChild>
                  <a href={href(t.id)} onClick={pick(t.id)}>
                    <t.icon aria-hidden />
                    {t.label}
                  </a>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </nav>
      {/* Every tab at its own width, out of sight, for the fold above. */}
      <div ref={measureRef} aria-hidden className="pointer-events-none invisible absolute top-0 left-0 flex h-0 w-0 overflow-hidden">
        {tabs.map((t) => tab(t, { tabIndex: -1, "aria-current": undefined }))}
      </div>
    </div>
  );
}
