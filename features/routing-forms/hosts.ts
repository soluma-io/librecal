import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { eventTypeHost } from "@/db/schema";
import type { RouteHostFilter, RoutingAnswers, RoutingRule } from "@/db/schema/routing";
import { type AttributeCatalog, filterMatches, type MemberAttributes } from "@/features/attributes/match";
import { loadCatalog, loadMemberAttributes } from "@/features/attributes/server/service";

/** Attribute routing (RTE-007, ADR-0015): which hosts of a team event type a route leaves. */

export type RoutedHost = { userId: string; weight: number | null };
export type RoutedHosts = { hosts: RoutedHost[]; usedFallback: boolean };

/**
 * Pure. Applies the route's `filter` to the hosts' attributes and the form answers; a host with
 * no attribute values counts as an empty member. Fallback and weights take effect in Task 56.
 */
export function routeHosts(input: {
  filter: RouteHostFilter;
  hosts: { userId: string }[];
  members: Map<string, MemberAttributes>;
  catalog: AttributeCatalog;
  answers: RoutingAnswers;
}): RoutedHosts {
  const none: MemberAttributes = new Map();
  const hosts = input.hosts
    .filter((h) => filterMatches(input.filter.filter, input.members.get(h.userId) ?? none, input.catalog, input.answers))
    .map((h): RoutedHost => ({ userId: h.userId, weight: null }));
  return { hosts, usedFallback: false };
}

/** I/O: the event type's host rows and their attributes, then `routeHosts`. */
export async function loadRoutedHosts(
  db: DbOrTx,
  form: { teamId: string | null },
  rule: Pick<RoutingRule, "action" | "hostFilter">,
  answers: RoutingAnswers,
): Promise<RoutedHosts | null> {
  if (!form.teamId || !rule.hostFilter || rule.action.kind !== "event_type") return null;
  const hosts = await db.select({ userId: eventTypeHost.userId }).from(eventTypeHost).where(eq(eventTypeHost.eventTypeId, rule.action.eventTypeId));
  const [catalog, members] = await Promise.all([
    loadCatalog(db, form.teamId),
    loadMemberAttributes(db, form.teamId, hosts.map((h) => h.userId)),
  ]);
  return routeHosts({ filter: rule.hostFilter, hosts, members, catalog, answers });
}
