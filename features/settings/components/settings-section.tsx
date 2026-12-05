import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Settings card surface: 8 px corners, token border, no shadow. */
export const settingsCardClass = "rounded-lg border border-border bg-card";

/**
 * One settings section: a 200 px description column beside its card on wide screens, stacked on
 * phones. `stacked` always stacks (the settings page lists its sections beside them); `id` names the heading so the section (and a radio group) can point at it.
 */
export function SettingsSection({
  id,
  title,
  description,
  danger,
  stacked,
  children,
}: {
  id: string;
  title: string;
  description: string;
  danger?: boolean;
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("grid items-start gap-3", stacked ? "" : "medium:grid-cols-[200px_minmax(0,1fr)] medium:gap-8")}
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className={cn("text-sm font-semibold", danger && "text-destructive")}>
          {title}
        </h2>
        <p className="text-xs leading-normal text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}
