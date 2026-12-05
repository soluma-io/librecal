import { AlertTriangle, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const tones = {
  attention: { box: "border-attention-border bg-attention-soft", text: "text-attention", Icon: AlertTriangle },
  warning: { box: "border-warning-border bg-warning", text: "text-warning-foreground", Icon: AlertTriangle },
  info: { box: "border-border bg-muted", text: "text-muted-foreground", Icon: Info },
} as const;

/** A notice above the page content: icon, title, optional detail, optional action at the end. */
export function Banner({ tone, title, children, action }: { tone: "attention" | "warning" | "info"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const { box, text, Icon } = tones[tone];
  return (
    <div role="status" className={cn("flex items-start gap-3 rounded-lg border px-3 py-2.5", box)}>
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", text)} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
        <span className="font-medium">{title}</span>
        {children && <span className="text-muted-foreground">{children}</span>}
      </div>
      {action}
    </div>
  );
}
