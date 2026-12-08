import type { ReactNode } from "react";

/** A row action's size: the app's 32 px button, 44 px on a touch screen. */
export const ROW_ACTION_CLASS = "shrink-0 pointer-coarse:h-11";

/**
 * One row of Home's "Needs you": what needs doing (14 px), at most one 13 px muted line under it,
 * and the way to do it on the right. Rows sit on hairlines, not in cards. On a phone (below 600 px)
 * the action always sits under the text, from its left edge, so every row reads the same way
 * whatever the length of its words (docs/04-development/ui-shell.md, rows on a phone).
 */
export function NeedsRow({ title, subline, action, id }: { title: ReactNode; subline?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <li data-needs={id} className="flex min-h-12 flex-col gap-2 border-b border-border px-2 py-2 medium:flex-row medium:items-center medium:gap-3">
      <div data-row-text className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">{title}</span>
        {subline && <span className="text-[13px] text-muted-foreground">{subline}</span>}
      </div>
      {action && <div data-row-action className="flex shrink-0 flex-wrap gap-2">{action}</div>}
    </li>
  );
}
