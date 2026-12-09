"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

export type ScrollEdges = { start: boolean; end: boolean };

/** Whether a row that scrolls sideways hides something before its start or past its end (a pixel of rounding is none). */
export function scrollEdges({ scrollLeft, scrollWidth, clientWidth }: { scrollLeft: number; scrollWidth: number; clientWidth: number }): ScrollEdges {
  return { start: scrollLeft > 1, end: scrollWidth - clientWidth - scrollLeft > 1 };
}

/**
 * The edges of `ref`'s sideways scroll that hide more: measured on scroll, and when the row or anything in it changes
 * size (a font arriving, a count changing).
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>({ start: false, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = scrollEdges(el);
      setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [ref]);
  return edges;
}

/**
 * The scroller's own class while it can hide tabs: focus brought into view stops clear of the arrows, so a tab
 * reached with the keyboard is never under one.
 */
export const SCROLL_MORE_ROW_CLASS = "scroll-px-10";

/**
 * The sign on a row of tabs that scrolls sideways (a phone) that more tabs lie past its edge: the row's last 40 px
 * fade into the background under a chevron. It lies over the row, in a `relative` frame around the scroller, not in
 * the row: so it never changes how far the row scrolls, and it covers the row's padding too. A tap scrolls the row on
 * by most of its width. It is a pointer for the eye and the hand only: the keyboard reaches every tab in order (each
 * scrolls into view as it takes focus) and a screen reader reads every tab, so it is hidden from both.
 */
export function ScrollMore({ edge, scroller }: { edge: "start" | "end"; scroller: RefObject<HTMLElement | null> }) {
  const Icon = edge === "end" ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      data-scroll-more={edge}
      onClick={() => {
        const el = scroller.current;
        if (el) el.scrollBy({ left: (edge === "end" ? 1 : -1) * Math.round(el.clientWidth * 0.66), behavior: "smooth" });
      }}
      className={
        edge === "end"
          ? "absolute inset-y-0 right-0 z-[1] flex w-10 cursor-pointer items-center justify-end bg-linear-to-r from-transparent to-background to-60% text-muted-foreground"
          : "absolute inset-y-0 left-0 z-[1] flex w-10 cursor-pointer items-center justify-start bg-linear-to-l from-transparent to-background to-60% text-muted-foreground"
      }
    >
      <Icon className="size-4" strokeWidth={1.75} />
    </button>
  );
}

/** The arrows of a scroller, placed beside it in its `relative` frame; `edges` from `useScrollEdges(scroller)`. */
export function ScrollArrows({ edges, scroller }: { edges: ScrollEdges; scroller: RefObject<HTMLElement | null> }) {
  return (
    <>
      {edges.start && <ScrollMore edge="start" scroller={scroller} />}
      {edges.end && <ScrollMore edge="end" scroller={scroller} />}
    </>
  );
}

/**
 * A row that scrolls sideways with the sign of more at whichever edge hides some (a row of tabs in a sheet):
 * `className` styles the frame (border, ground, bleed), `rowClassName` the row that scrolls inside it.
 */
export function ScrollRow({ className, rowClassName, children }: { className: string; rowClassName: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(ref);
  return (
    <div className={`relative ${className}`}>
      <div ref={ref} data-scroll-row className={`overflow-x-auto [scrollbar-width:none] ${SCROLL_MORE_ROW_CLASS} ${rowClassName}`}>
        {children}
      </div>
      <ScrollArrows edges={edges} scroller={ref} />
    </div>
  );
}
