import { getTranslations } from "next-intl/server";
import { ConfigChips, NEVER_CUT } from "@/components/config-list";
import { RowMenu } from "@/components/overflow-menu";
import { cn } from "@/lib/cn";
import type { FormatPrefs } from "@/lib/format";
import { type DeliveryFacts, deliveryRow } from "../overview";
import { SUBSCRIBABLE_TRIGGERS, type SubscribableTrigger } from "../payload";
import { MAX_DELIVERY_ATTEMPTS } from "../server/overview";
import { RetryDelivery, RetryErrors } from "./retry-delivery";
import { type TriggerT, triggerNames } from "./trigger-text";

/** Time, event, response, duration, attempt, the row's ⋮; a phone keeps time, event, response and the ⋮. */
const GRID =
  "grid grid-cols-[64px_minmax(0,1fr)_44px_28px] items-center gap-3 px-2 medium:grid-cols-[110px_minmax(0,1fr)_70px_80px_minmax(0,140px)_28px]";
const WIDE = "max-medium:hidden";

export type Delivery = DeliveryFacts & { id: string; trigger: string; latencyMs: number | null };

/**
 * One webhook's delivery log, on its page: the latest deliveries with All and Failed as count
 * chips (`?show=failed`), a failed response in the attention colour, and Retry in a finally
 * failed delivery's ⋮. Every text is written on the server, in the viewer's language and zone.
 */
export async function WebhookDeliveries({
  url,
  deliveries,
  show,
  now,
  prefs,
  baseHref,
}: {
  url: string;
  deliveries: readonly Delivery[];
  show: "all" | "failed";
  now: number;
  prefs: FormatPrefs;
  /** The webhook page's own address; the chips add `show`. */
  baseHref: string;
}) {
  const [t, log, automation, say] = await Promise.all([
    getTranslations("integrations.webhook"),
    getTranslations("automation.webhooks.log"),
    getTranslations("automation.webhooks"),
    getTranslations("automation.webhooks.text"),
  ]);
  const names = triggerNames(automation as TriggerT, "triggerLog");
  const labelOf = (trigger: string) =>
    SUBSCRIBABLE_TRIGGERS.some((s) => s === trigger)
      ? names[trigger as SubscribableTrigger]
      : trigger === "PING"
        ? log("testEvent")
        : trigger;
  const rows = deliveries.map((d) =>
    deliveryRow({ ...d, url }, { now, prefs, maxAttempts: MAX_DELIVERY_ATTEMPTS }, say),
  );
  const failed = rows.filter((r) => r.failed);
  const shown = show === "failed" ? failed : rows;
  return (
    <RetryErrors>
      <div className="flex min-w-0 flex-col gap-4">
        {rows.length > 0 && (
          <ConfigChips
            label={t("deliveriesFilter")}
            chips={[
              { label: t("allDeliveries"), count: rows.length, href: baseHref, current: show === "all" },
              {
                label: t("failedDeliveries"),
                count: failed.length,
                href: `${baseHref}?show=failed`,
                current: show === "failed",
              },
            ]}
          />
        )}
        {shown.length === 0 ? (
          <p className="px-2 text-sm text-muted-foreground">
            {show === "failed" && rows.length > 0 ? t("emptyFailed") : t("emptyDeliveries")}
          </p>
        ) : (
          <div role="table" aria-label={log("label")} className="flex min-w-0 flex-col">
            <div role="row" className={cn("h-8 border-b border-border text-xs text-muted-foreground", GRID)}>
              <span role="columnheader">{log("time")}</span>
              <span role="columnheader">{log("event")}</span>
              <span role="columnheader">{log("response")}</span>
              <span role="columnheader" className={WIDE}>
                {log("duration")}
              </span>
              <span role="columnheader" className={WIDE}>
                {log("attempt")}
              </span>
              <span role="columnheader" className="sr-only">
                {log("actions")}
              </span>
            </div>
            {shown.map((d) => (
              <div
                key={d.id}
                role="row"
                className={cn("min-h-8 border-b border-border py-1 pointer-coarse:min-h-11", GRID)}
              >
                <time role="cell" dateTime={d.whenIso} className={cn("truncate", NEVER_CUT)}>
                  {d.when}
                </time>
                <span role="cell" className="truncate" title={labelOf(d.trigger)}>
                  {labelOf(d.trigger)}
                </span>
                <span
                  role="cell"
                  title={d.response.label}
                  className={cn("tabular-nums", d.failed ? "font-semibold text-attention" : "text-muted-foreground")}
                >
                  {d.response.short}
                </span>
                <span role="cell" className={cn(WIDE, "tabular-nums text-muted-foreground")}>
                  {d.duration}
                </span>
                <span role="cell" className={cn(WIDE, "truncate text-muted-foreground")} title={d.attempt}>
                  {d.attempt}
                </span>
                <span role="cell" className="flex justify-end">
                  {d.retryable && (
                    <RowMenu label={log("rowMenu", { event: labelOf(d.trigger), when: d.when })}>
                      <RetryDelivery deliveryId={d.id} />
                    </RowMenu>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </RetryErrors>
  );
}
