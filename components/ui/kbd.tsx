import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** A keyboard shortcut hint: 1 px edge, 12 px muted text. */
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return <kbd className={cn("inline-flex h-5 items-center rounded border border-border px-1 font-sans text-xs text-muted-foreground", className)} {...props} />;
}
