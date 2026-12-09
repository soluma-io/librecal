import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A page's width (docs/04-development/ui-shell.md). `list`: tables, lists and calendar views span the
 * main view. `form`: configuration pages and editors are one readable column of at most 760 px. Both
 * start at the same left edge, 16 px in from the main view, at every width; neither is ever centred.
 */
export type PageKind = "list" | "form";

/**
 * How far the bars' own contents reach on each kind, so a tab row's end slot and the save footer's
 * buttons end on the content's right edge: the form column's on a form page, the 16 px gutter on a
 * list page. `--content-max` is the content's width from its 16 px edge; `--row-max` the same from
 * a tab row's 8 px padding.
 */
const BAR_REACH: Record<PageKind, CSSProperties> = {
  list: { ["--content-max" as string]: "none", ["--row-max" as string]: "none" },
  form: { ["--content-max" as string]: "760px", ["--row-max" as string]: "calc(760px + 0.5rem)" },
};

/** The content box of each kind: its gaps between blocks (sections of a form are 32 apart). */
const CONTENT_CLASS: Record<PageKind, string> = {
  list: "flex w-full min-w-0 flex-col gap-4",
  form: "flex w-full min-w-0 max-w-[760px] flex-col gap-8",
};

/**
 * Every page of the app, the one frame: the top bar, an optional row of tabs under it (a ViewRow, the
 * configuration tabs or an editor's sections), then the content at the page's width, 16 px under the
 * bars, and an editor's SaveFooter pinned to the foot. A side panel (`sheet`) sits beside it.
 */
export function PageFrame({ kind, header, tabs, footer, sheet, children, className }: {
  kind: PageKind;
  /** The PageHeader. */
  header: ReactNode;
  tabs?: ReactNode;
  /** An editor's SaveFooter (Save is never in the top bar). */
  footer?: ReactNode;
  sheet?: ReactNode;
  children: ReactNode;
  /** Extra classes for the content box. */
  className?: string;
}) {
  return (
    <>
      <div data-page-kind={kind} style={BAR_REACH[kind]} className="flex w-full min-w-0 flex-1 flex-col">
        {header}
        {tabs}
        <div className={cn("flex min-w-0 flex-1 flex-col px-4 pt-4", footer ? "pb-0" : "pb-6")}>
          <div data-shell="content" className={cn(CONTENT_CLASS[kind], className)}>
            {children}
          </div>
          {footer}
        </div>
      </div>
      {sheet}
    </>
  );
}
