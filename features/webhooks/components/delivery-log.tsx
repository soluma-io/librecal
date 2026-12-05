import { RowMenu } from "@/components/overflow-menu";
import { cn } from "@/lib/cn";
import type { FormatPrefs } from "@/lib/format";
import { type DeliveryRow, deliveryRow } from "../overview";
import { SUBSCRIBABLE_TRIGGERS, TRIGGER_LABELS } from "../payload";
import { MAX_DELIVERY_ATTEMPTS, type WebhookOverview } from "../server/overview";
import { RetryItem } from "./webhook-controls";

/** Time, event, endpoint, response, duration, attempt, the row's ⋮; below 600 px the event, duration and attempt drop out. */
const GRID = "grid grid-cols-[64px_minmax(0,1fr)_40px_28px] items-center gap-3 px-2 medium:grid-cols-[110px_160px_minmax(0,1fr)_90px_80px_70px_28px]";

/** The overview's recent deliveries as table rows, formatted on the server, narrowed to the failed ones on request. */
export function deliveryRows(overview: WebhookOverview, now: number, prefs: FormatPrefs, show: "all" | "failed"): DeliveryRow[] {
  const rows = overview.recent.map((d) => ({ ...deliveryRow(d, { now, prefs, maxAttempts: MAX_DELIVERY_ATTEMPTS }), endpoint: d.url.replace(/^https?:\/\//, "") }));
  return show === "failed" ? rows.filter((r) => r.failed) : rows;
}

function labelOf(trigger: string): string {
  if (SUBSCRIBABLE_TRIGGERS.some((t) => t === trigger)) return TRIGGER_LABELS[trigger as keyof typeof TRIGGER_LABELS].replace(/ \(.*\)$/, "");
  return trigger === "PING" ? "Test event" : trigger;
}

/**
 * A scope's recent deliveries as a table (API-003): a failed response in the attention colour, and the
 * row's ⋮ with Retry for deliveries that finally failed. `rows` is already narrowed by the view row's filter.
 */
export function DeliveryLog({ rows, redeliver, emptyText }: { rows: readonly DeliveryRow[]; redeliver: (deliveryId: string) => Promise<void>; emptyText: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <div role="table" aria-label="Deliveries" className="flex flex-col">
      <div role="row" className={cn("h-8 border-b border-border text-xs font-medium text-muted-foreground", GRID)}>
        <span role="columnheader">Time</span>
        <span role="columnheader" className="max-medium:hidden">
          Event
        </span>
        <span role="columnheader">Endpoint</span>
        <span role="columnheader">Response</span>
        <span role="columnheader" className="max-medium:hidden">
          Duration
        </span>
        <span role="columnheader" className="max-medium:hidden">
          Attempt
        </span>
        <span role="columnheader" className="sr-only">
          Actions
        </span>
      </div>
      {rows.map((d) => (
        <div key={d.id} role="row" className={cn("min-h-10 border-b border-border py-1.5", GRID)}>
          <time role="cell" dateTime={d.whenIso} className="tabular-nums">
            {d.when}
          </time>
          <span role="cell" className="truncate max-medium:hidden">
            {labelOf(d.trigger)}
          </span>
          <span role="cell" className="truncate text-muted-foreground" title={`${labelOf(d.trigger)}: ${d.endpoint}`}>
            {d.endpoint}
          </span>
          <span role="cell" className={cn("tabular-nums", d.failed && "font-semibold text-attention")}>
            {d.response.label.replace(/ (OK|Error)$/, "")}
          </span>
          <span role="cell" className="tabular-nums max-medium:hidden">
            {d.duration}
          </span>
          <span role="cell" className="truncate text-muted-foreground max-medium:hidden" title={d.attempt}>
            {d.attempt}
          </span>
          <span role="cell">
            <RowMenu label={`${labelOf(d.trigger)} at ${d.when}`}>
              <RetryItem deliveryId={d.id} retryable={d.retryable} redeliver={redeliver} />
            </RowMenu>
          </span>
        </div>
      ))}
    </div>
  );
}
