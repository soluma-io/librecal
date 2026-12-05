import { type DeliveryFacts, timeAgo } from "../overview";
import { SUBSCRIBABLE_TRIGGERS, TRIGGER_LABELS } from "../payload";

const subscribable = new Set<string>(SUBSCRIBABLE_TRIGGERS);

/** "Created, Cancelled, Rescheduled": the trigger names without their "Booking" prefix. */
export function triggerNames(triggers: readonly string[]): string {
  return triggers
    .filter((t) => subscribable.has(t))
    .map((t) => {
      const label = TRIGGER_LABELS[t as keyof typeof TRIGGER_LABELS].replace(/ \(.*\)$/, "").replace(/^Booking /, "");
      return label.charAt(0).toUpperCase() + label.slice(1);
    })
    .join(", ");
}

/** "Last: 200, 2 min ago", "Last: no response, 1 h ago", "Queued" or "Never". */
export function lastText(latest: readonly DeliveryFacts[], now: number): string {
  const d = latest.find((x) => x.status !== "pending" || x.attempts > 0);
  if (!d) return latest.length > 0 ? "Queued" : "Never";
  return `Last: ${d.responseStatus ?? "no response"}, ${timeAgo(d.createdAt.getTime(), now)}`;
}
