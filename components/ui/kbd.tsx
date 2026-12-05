import type { ReactNode } from "react";

/** A keyboard shortcut hint: 1 px edge, 12 px muted text. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 items-center rounded border border-border px-1 font-sans text-xs text-muted-foreground">
      {children}
    </kbd>
  );
}
