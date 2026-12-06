import { getTranslations } from "next-intl/server";
import { RowMenu } from "@/components/overflow-menu";
import { cn } from "@/lib/cn";
import type { FormatPrefs } from "@/lib/format";
import { type DeliveryRow, deliveryRow, type Say } from "../overview";
import { SUBSCRIBABLE_TRIGGERS, type SubscribableTrigger } from "../payload";
import { MAX_DELIVERY_ATTEMPTS, type WebhookOverview } from "../server/overview";
import { type TriggerT, triggerNames } from "./trigger-text";
import { RetryItem } from "./webhook-controls";

/** Time, event, endpoint, response, duration, attempt, the row's ⋮; below 600 px the event, duration and attempt drop out. */
const GRID = "grid grid-cols-[64px_minmax(0,1fr)_40px_28px] items-center gap-3 px-2 medium:grid-cols-[110px_160px_minmax(0,1fr)_90px_80px_70px_28px]";

/** The overview's recent deliveries as table rows, formatted on the server, narrowed to the failed ones on request. */
export function deliveryRows(overview: WebhookOverview, now: number, prefs: FormatPrefs, show: "all" | "failed", say: Say): DeliveryRow[] {
  const rows = overview.recent.map((d) => ({ ...deliveryRow(d, { now, prefs, maxAttempts: MAX_DELIVERY_ATTEMPTS }, say), endpoint: d.url.replace(/^https?:\/\//, "") }));
  return show === "failed" ? rows.filter((r) => r.failed) : rows;
}

/** The event's name in the page's language; an unknown trigger shows as it is stored. */
function labelOf(trigger: string, names: Record<SubscribableTrigger, string>, testEvent: string): string {
  if (SUBSCRIBABLE_TRIGGERS.some((t) => t === trigger)) return names[trigger as SubscribableTrigger];
  return trigger === "PING" ? testEvent : trigger;
}

/**
 * A scope's recent deliveries as a table (API-003): a failed response in the attention colour, and the
 * row's ⋮ with Retry for deliveries that finally failed. `rows` is already narrowed by the view row's filter.
 */
export async function DeliveryLog({ rows, redeliver, emptyText }: { rows: readonly DeliveryRow[]; redeliver: (deliveryId: string) => Promise<void>; emptyText: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  const t = await getTranslations("automation.webhooks");
  const names = triggerNames(t as TriggerT, "triggerLog");
  const labelFor = (trigger: string) => labelOf(trigger, names, t("log.testEvent"));
  return (
    <div role="table" aria-label={t("log.label")} className="flex flex-col">
      <div role="row" className={cn("h-8 border-b border-border text-xs font-medium text-muted-foreground", GRID)}>
        <span role="columnheader">{t("log.time")}</span>
        <span role="columnheader" className="max-medium:hidden">
          {t("log.event")}
        </span>
        <span role="columnheader">{t("log.endpoint")}</span>
        <span role="columnheader">{t("log.response")}</span>
        <span role="columnheader" className="max-medium:hidden">
          {t("log.duration")}
        </span>
        <span role="columnheader" className="max-medium:hidden">
          {t("log.attempt")}
        </span>
        <span role="columnheader" className="sr-only">
          {t("log.actions")}
        </span>
      </div>
      {rows.map((d) => (
        <div key={d.id} role="row" className={cn("min-h-10 border-b border-border py-1.5", GRID)}>
          <time role="cell" dateTime={d.whenIso} className="tabular-nums">
            {d.when}
          </time>
          <span role="cell" className="truncate max-medium:hidden">
            {labelFor(d.trigger)}
          </span>
          <span role="cell" className="truncate text-muted-foreground" title={t("log.rowTitle", { event: labelFor(d.trigger), endpoint: d.endpoint })}>
            {d.endpoint}
          </span>
          <span role="cell" className={cn("tabular-nums", d.failed && "font-semibold text-attention")}>
            {d.response.short}
          </span>
          <span role="cell" className="tabular-nums max-medium:hidden">
            {d.duration}
          </span>
          <span role="cell" className="truncate text-muted-foreground max-medium:hidden" title={d.attempt}>
            {d.attempt}
          </span>
          <span role="cell">
            <RowMenu label={t("log.rowMenu", { event: labelFor(d.trigger), when: d.when })}>
              <RetryItem deliveryId={d.id} retryable={d.retryable} redeliver={redeliver} />
            </RowMenu>
          </span>
        </div>
      ))}
    </div>
  );
}
