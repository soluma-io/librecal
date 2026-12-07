import type { ReactNode } from "react";

/** A row action's size: the app's 32 px button, 44 px on a touch screen. */
export const ROW_ACTION_CLASS = "shrink-0 pointer-coarse:h-11";

/**
 * One row of Home's "Needs you": what needs doing (14 px), at most one 13 px muted line under it,
 * and the way to do it on the right. Rows sit on hairlines, not in cards; on a phone the action
 * wraps under the text when both do not fit.
 */
export function NeedsRow({ title, subline, action, id }: { title: ReactNode; subline?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <li data-needs={id} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-2 py-2">
      <div className="flex min-w-[12rem] flex-1 flex-col">
        <span className="text-sm font-medium">{title}</span>
        {subline && <span className="text-[13px] text-muted-foreground">{subline}</span>}
      </div>
      {action && <div className="flex shrink-0 gap-2">{action}</div>}
    </li>
  );
}
