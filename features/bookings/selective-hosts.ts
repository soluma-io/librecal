import type { HostPlan } from "./server/create";

/**
 * TEAM-018: narrows a collective event type to some of its hosts. Null (a 404) for an unknown
 * username or an empty selection; `null` usernames mean "no selection" and keep everyone.
 */
export function selectHosts(hosts: HostPlan[], usernames: string[] | null): HostPlan[] | null {
  if (usernames === null) return hosts;
  const wanted = new Set(usernames.map((u) => u.trim().toLowerCase()));
  const known = new Set(hosts.map((h) => h.host.username.toLowerCase()));
  if (!wanted.size || [...wanted].some((u) => !known.has(u))) return null;
  return hosts.filter((h) => wanted.has(h.host.username.toLowerCase()));
}

/** "cy,dee" from `?hosts=` into usernames; null when absent or blank. */
export function parseHostsParam(value: string | undefined): string[] | null {
  if (value === undefined || !value.trim()) return null;
  return value.split(",").map((u) => u.trim()).filter(Boolean);
}

/**
 * The selection only applies to a collective event type that opted in (`allowSelectiveHosts`);
 * otherwise the parameter is ignored so a booker cannot drop a required host.
 */
export function narrowHosts(
  eventType: { schedulingType: string | null; allowSelectiveHosts: boolean },
  hosts: HostPlan[],
  usernames: string[] | null | undefined,
): HostPlan[] | null {
  if (!usernames || eventType.schedulingType !== "collective" || !eventType.allowSelectiveHosts) return hosts;
  return selectHosts(hosts, usernames);
}
