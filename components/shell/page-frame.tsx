import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A page's width (docs/04-development/ui-shell.md). `list`: tables, lists and calendar views span the
 * main view. `form`: configuration pages and editors are one readable column of at most 760 px. Both
 * start at the same left edge, 16 px in from the main view, at every width; neither is ever centred.
 */
export type PageKind = "list" | "form";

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
      <div data-page-kind={kind} className="flex w-full min-w-0 flex-1 flex-col">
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
