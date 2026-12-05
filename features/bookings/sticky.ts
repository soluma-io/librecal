/**
 * TEAM-012: a round-robin reschedule stays with the current organizer. Fixed hosts always stay;
 * when the organizer is no longer in the pool, everyone stays (the booker is never stuck).
 */
export function stickyHosts<T extends { host: { id: string }; fixed: boolean }>(hosts: readonly T[], previousOrganizerId: string | null | undefined): T[] {
  const sticky = previousOrganizerId ? hosts.find((h) => !h.fixed && h.host.id === previousOrganizerId) : undefined;
  return sticky ? hosts.filter((h) => h.fixed || h === sticky) : [...hosts];
}
