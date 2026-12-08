import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A configuration page's content (design-kit rule 13): stacked sections that save on change, in a
 * PageFrame of kind `form`. The top bar is the app's one PageHeader.
 */
export type { Crumb } from "@/components/page-header";

/** One section: a heading, a short description, then its control. No card and no divider. */
export function ConfigSection({ id, title, description, children, className }: {
  id: string; title: string; description?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-4", className)}>
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
