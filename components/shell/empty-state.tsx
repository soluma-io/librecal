import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * The layout standard's empty list: centred, an 80 px white circle with a soft shadow holding the
 * object's 32 px icon, "No <objects> yet" at 20 px semibold, one 13 px muted line on what belongs
 * here, a faint warm glow from below. No button (the top bar's "+ <object>" is the way in), except
 * a "no results" state's Clear search, passed as `action`.
 */
export function EmptyState({ icon: Icon, title, children, action, className }: {
  icon: LucideIcon;
  title: string;
  /** One line on what belongs here. */
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-empty-state=""
      className={cn(
        "relative flex flex-col items-center justify-center gap-2 overflow-hidden px-6 py-16 text-center",
        "bg-[radial-gradient(60%_50%_at_50%_100%,rgb(248_192_95/0.10),transparent)]",
        className,
      )}
    >
      <span className="mb-2 grid size-20 place-items-center rounded-full bg-white shadow-[0_2px_12px_rgb(28_27_23/0.08)] dark:bg-white/10">
        <Icon className="size-8 text-muted-foreground" strokeWidth={1.5} aria-hidden />
      </span>
      <h2 data-type-exception className="text-xl font-semibold">{title}</h2>
      {children && <p className="max-w-sm text-[13px] text-muted-foreground">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
