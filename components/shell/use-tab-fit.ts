"use client";

import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

/** How many tabs fit in `room` px beside a "+N More" button of `moreWidth`; all of them when they fit whole. At least one. */
export function fitCount(widths: readonly number[], room: number, moreWidth: number): number {
  if (widths.reduce((a, b) => a + b, 0) <= room) return widths.length;
  let used = moreWidth;
  let n = 0;
  while (n < widths.length && used + widths[n] <= room) used += widths[n++];
  return Math.max(1, n);
}

/** The tabs to show and the ones that fold. The picked tab always shows: it takes the last visible place when it would fold away. */
export function splitTabs<T>(items: readonly T[], fit: number, currentIndex: number): { shown: T[]; folded: T[] } {
  let shown = items.slice(0, fit);
  if (currentIndex >= fit) shown = [...items.slice(0, Math.max(0, fit - 1)), items[currentIndex]];
  return { shown, folded: items.filter((i) => !shown.includes(i)) };
}

/**
 * How many tabs fit in `box`, measured from `measure`, a hidden copy of every tab at its own width. From 600 px up the
 * rest fold into "+N More"; below it the row scrolls sideways and every tab shows. `gutter` is the room `box` keeps
 * for its own padding. The fit is measured again when the box or any tab changes size (a font arriving), and when
 * `key` changes: pass the tabs' words and counts, so a new label or count refolds without waiting for a resize.
 */
export function useTabFit(
  box: RefObject<HTMLElement | null>,
  measure: RefObject<HTMLElement | null>,
  count: number,
  { gutter = 0, moreWidth = 96, key = "" }: { gutter?: number; moreWidth?: number; key?: string } = {},
): number {
  const [fit, setFit] = useState(count);
  useLayoutEffect(() => {
    const el = box.current;
    const hidden = measure.current;
    if (!el || !hidden) return;
    const update = () => {
      if (!window.matchMedia("(min-width: 37.5rem)").matches) return setFit(count);
      const widths = [...hidden.children].map((c) => (c as HTMLElement).offsetWidth + 4);
      setFit(fitCount(widths, el.clientWidth - gutter, moreWidth));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of hidden.children) observer.observe(child);
    return () => observer.disconnect();
  }, [box, measure, count, gutter, moreWidth, key]);
  return fit;
}

/**
 * Brings the picked tab into view in a row that scrolls sideways (a phone), so the row never opens on tabs that
 * hide where you are. Only the row scrolls, never the page.
 */
export function useCurrentTabInView(ref: RefObject<HTMLElement | null>, current: string | number | undefined) {
  useEffect(() => {
    const tab = ref.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!tab) return;
    let box: HTMLElement | null = tab.parentElement;
    while (box && box.scrollWidth <= box.clientWidth) box = box === ref.current?.parentElement ? null : box.parentElement;
    if (!box) return;
    const left = tab.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
    box.scrollLeft = Math.max(0, left - (box.clientWidth - tab.offsetWidth) / 2);
  }, [ref, current]);
}
