import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { booking, routingFormResponse } from "@/db/schema";
import type { HostPlan } from "./create";

/** RTE-004 / RTE-007: the routing response behind a booking page visit, and the hosts it narrowed to. */

type Routed = { responseId: string; hosts: { userId: string; weight: number | null }[] | null; queueKey: string | null };

/** Only a response that routed to this very event type and has no booking yet counts. */
async function usableResponse(db: DbOrTx, id: string | undefined, eventTypeId: string): Promise<Routed | null> {
  if (!id) return null;
  const [row] = await db
    .select({ action: routingFormResponse.action, routedHosts: routingFormResponse.routedHosts, queueKey: routingFormResponse.queueKey })
    .from(routingFormResponse)
    .where(eq(routingFormResponse.id, id));
  if (row?.action.kind !== "event_type" || row.action.eventTypeId !== eventTypeId) return null;
  // One response leads to one booking: a shared or replayed URL doesn't attach it again.
  const [used] = await db.select({ id: booking.id }).from(booking).where(eq(booking.routingFormResponseId, id)).limit(1);
  return used ? null : { responseId: id, hosts: row.routedHosts, queueKey: row.queueKey };
}

/** RTE-004: the response id, when it may be linked to a booking of this event type. */
export async function routingResponseFor(db: DbOrTx, id: string | undefined, eventTypeId: string): Promise<string | null> {
  return (await usableResponse(db, id, eventTypeId))?.responseId ?? null;
}

/** RTE-007: as `routingResponseFor`, plus the response carries routed hosts. */
export async function routedHostsFor(
  db: DbOrTx,
  responseId: string | undefined,
  eventTypeId: string,
): Promise<{ responseId: string; hosts: { userId: string; weight: number | null }[]; queueKey: string | null } | null> {
  const found = await usableResponse(db, responseId, eventTypeId);
  return found?.hosts ? { responseId: found.responseId, hosts: found.hosts, queueKey: found.queueKey } : null;
}

/**
 * Keeps fixed hosts and the routed pool hosts, each with its routed weight when it has one. When
 * no pool host is left (the members were removed since), returns `plans` unchanged so the booker
 * still gets a working page.
 */
export function narrowToRouted(plans: HostPlan[], routed: { userId: string; weight: number | null }[]): HostPlan[] {
  const weights = new Map(routed.map((r) => [r.userId, r.weight]));
  const kept = plans.filter((p) => p.fixed || weights.has(p.host.id));
  if (!kept.some((p) => !p.fixed)) return plans;
  return kept.map((p) => {
    const weight = p.fixed ? null : weights.get(p.host.id) ?? null;
    return weight === null ? p : { ...p, weight };
  });
}
