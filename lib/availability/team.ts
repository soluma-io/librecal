import { computeSlots, firstSlotPerDay, wholeLocalDays } from "./slots";
import type { EventTypeInput, ExcludedSlot, HostInput, Ms, Slot, SlotQuery } from "./types";

/**
 * Team availability (TEAM-004/005/007): per-host slots from the single-host engine, combined.
 *
 * - Every **fixed** host must be free (collective = all hosts fixed).
 * - When there is a round-robin **pool**, at least one pool host of **every** host group must
 *   also be free; the slot carries the free pool hosts so the booking step can pick one per
 *   group (TEAM-006, TEAM-014). Pool hosts without a group form one implicit group.
 *
 * Pure: the same inputs always give the same slots (NFR-005).
 */

export interface TeamHostInput {
  readonly host: HostInput;
  /** Always attends. In a collective event type every host is fixed. */
  readonly fixed: boolean;
  /** Round-robin host group (TEAM-014). Pool hosts without one form one implicit group. */
  readonly groupId?: string;
}

export interface TeamSlot extends Slot {
  /** Pool hosts free at this slot (round robin only), in input order. */
  readonly poolHostIds?: readonly string[];
  /** The same free pool hosts by group id (`""` = the implicit group); every group is non-empty. */
  readonly poolHostIdsByGroup?: ReadonlyMap<string, readonly string[]>;
}

export interface TeamSlotResult {
  readonly slots: readonly TeamSlot[];
  /** With `explain`: per host, why each of its candidates was excluded. */
  readonly excludedByHost?: ReadonlyMap<string, readonly ExcludedSlot[]>;
}

const key = (s: Slot) => `${s.start}:${s.end}`;

/**
 * The zone a team's days are counted in for "only the first slot": the first fixed host's
 * schedule, else the first host's. With a common team schedule (TEAM-016) every host shares it.
 */
export function teamTimeZone(hosts: readonly TeamHostInput[]): string {
  return (hosts.find((h) => h.fixed) ?? hosts[0]).host.schedule.timeZone;
}

/**
 * Combined slots of a team. With `onlyFirstSlot` the rule applies to the team's combined times
 * (the earliest time any valid host combination can take), not to each host on their own.
 */
export function computeTeamSlots(event: EventTypeInput, hosts: readonly TeamHostInput[], query: SlotQuery): TeamSlotResult {
  if (!hosts.length) return { slots: [] };
  if (!event.onlyFirstSlot) return combine(event, hosts, query);
  const tz = teamTimeZone(hosts);
  const result = combine({ ...event, onlyFirstSlot: false }, hosts, { ...query, window: wholeLocalDays(query.window, tz) });
  const inWindow = (s: Slot) => s.start >= query.window.start && s.start < query.window.end;
  const slots = firstSlotPerDay(result.slots, tz).filter(inWindow);
  if (!result.excludedByHost) return { slots };
  return { slots, excludedByHost: new Map([...result.excludedByHost].map(([id, list]) => [id, list.filter(inWindow)])) };
}

/**
 * Booking-time check of the team-wide rules that per-host checks can't see (today: only the
 * first slot of the day). True when the engine would offer exactly this slot to the team.
 */
export function isTeamSlotOffered(event: EventTypeInput, hosts: readonly TeamHostInput[], slot: Slot, context: { now: Ms; rescheduleUid?: string }): boolean {
  const pad = 36 * 60 * 60_000;
  const { slots } = computeTeamSlots(event, hosts, { now: context.now, window: { start: slot.start - pad, end: slot.start + pad }, rescheduleUid: context.rescheduleUid });
  return slots.some((s) => s.start === slot.start && s.end === slot.end);
}

function combine(event: EventTypeInput, hosts: readonly TeamHostInput[], query: SlotQuery): TeamSlotResult {
  const fixed = hosts.filter((h) => h.fixed);
  const pool = hosts.filter((h) => !h.fixed);
  const perHost = new Map(hosts.map((h) => [h.host.userId, computeSlots(event, h.host, query)]));
  const freeKeys = (id: string) => new Set(perHost.get(id)!.slots.map(key));

  // Candidates: slots of the first fixed host (they must all agree), else the pool's union.
  const seed = fixed.length ? perHost.get(fixed[0].host.userId)!.slots : pool.flatMap((h) => perHost.get(h.host.userId)!.slots);
  const fixedFree = fixed.slice(1).map((h) => freeKeys(h.host.userId));
  const poolFree = pool.map((h) => ({ id: h.host.userId, group: h.groupId ?? "", free: freeKeys(h.host.userId) }));
  const groupIds = [...new Set(poolFree.map((p) => p.group))];

  const byKey = new Map<string, TeamSlot>();
  for (const slot of seed) {
    const k = key(slot);
    if (byKey.has(k) || !fixedFree.every((set) => set.has(k))) continue;
    if (!pool.length) {
      byKey.set(k, { start: slot.start, end: slot.end });
      continue;
    }
    const freePool = poolFree.filter((p) => p.free.has(k));
    const poolHostIdsByGroup = new Map(groupIds.map((g) => [g, freePool.filter((p) => p.group === g).map((p) => p.id)]));
    if ([...poolHostIdsByGroup.values()].every((ids) => ids.length)) byKey.set(k, { start: slot.start, end: slot.end, poolHostIds: freePool.map((p) => p.id), poolHostIdsByGroup });
  }
  const slots = [...byKey.values()].toSorted((a, b) => a.start - b.start);
  if (!query.explain) return { slots };
  return { slots, excludedByHost: new Map([...perHost].map(([id, r]) => [id, r.excluded ?? []])) };
}

/**
 * Booking-time check for one slot: which hosts can take it. `ok` needs every fixed host free and,
 * with a pool, at least one free host in every group (TEAM-005/007, TEAM-014).
 */
export function teamSlotAvailability(
  isFree: (hostId: string) => boolean,
  hosts: readonly { userId: string; fixed: boolean; groupId?: string }[],
): { ok: true; poolHostIds: string[] } | { ok: false; blockedBy: string } {
  const blockedFixed = hosts.find((h) => h.fixed && !isFree(h.userId));
  if (blockedFixed) return { ok: false, blockedBy: blockedFixed.userId };
  const pool = hosts.filter((h) => !h.fixed);
  const poolHostIds = pool.filter((h) => isFree(h.userId)).map((h) => h.userId);
  const emptyGroup = [...new Set(pool.map((h) => h.groupId ?? ""))].find((g) => !pool.some((h) => (h.groupId ?? "") === g && isFree(h.userId)));
  if (emptyGroup !== undefined) return { ok: false, blockedBy: emptyGroup ? `group:${emptyGroup}` : "pool" };
  return { ok: true, poolHostIds };
}
