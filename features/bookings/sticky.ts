/**
 * TEAM-012: a round-robin reschedule stays with the previous hosts. Fixed hosts always stay; in
 * each host group (TEAM-014) the pool host who was on the previous booking stays. A group whose
 * previous host is no longer a host keeps all its members (the booker is never stuck).
 */
export function stickyHosts<T extends { host: { id: string }; fixed: boolean; groupId?: string | null }>(hosts: readonly T[], previousHostIds: readonly string[] | string | null | undefined): T[] {
  // A bare organizer id (or nothing) is accepted for callers that predate host groups.
  const previous = new Set(typeof previousHostIds === "string" ? [previousHostIds] : (previousHostIds ?? []));
  const keptGroups = new Set(hosts.filter((h) => !h.fixed && previous.has(h.host.id)).map((h) => h.groupId ?? ""));
  return hosts.filter((h) => h.fixed || !keptGroups.has(h.groupId ?? "") || previous.has(h.host.id));
}
