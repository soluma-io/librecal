import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A number with its label: 1 px edge, radius 8, padding 12; label 13 muted, value 20 semibold. */
export function StatTile({ label, value, children, className }: { label: string; value: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1 rounded-lg border border-border p-3", className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
      {children && <span className="text-xs text-muted-foreground">{children}</span>}
    </div>
  );
}
