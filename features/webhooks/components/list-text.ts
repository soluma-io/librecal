import { type DeliveryFacts, type Say, timeAgo } from "../overview";
import { SUBSCRIBABLE_TRIGGERS, type SubscribableTrigger } from "../payload";

const subscribable = new Set<string>(SUBSCRIBABLE_TRIGGERS);

/** "Created, Cancelled, Rescheduled": the short trigger names (`triggerShort`), in the hook's order. */
export function triggerList(triggers: readonly string[], short: Readonly<Record<SubscribableTrigger, string>>): string {
  return triggers
    .filter((t) => subscribable.has(t))
    .map((t) => short[t as SubscribableTrigger])
    .join(", ");
}

/** "Last: 200, 2 min ago", "Last: no response, 1 h ago", "Queued" or "Never". */
export function lastText(latest: readonly DeliveryFacts[], now: number, say: Say): string {
  const d = latest.find((x) => x.status !== "pending" || x.attempts > 0);
  if (!d) return latest.length > 0 ? say("queued") : say("never");
  return say("lastResponse", { response: d.responseStatus ?? say("noResponseLower"), ago: timeAgo(d.createdAt.getTime(), now, say) });
}
