import { and, count, eq, gte, inArray } from "drizzle-orm";
import type { Database, DbOrTx, Tx } from "@/db/client";
import { booking, eventTypeHost, membership, user } from "@/db/schema";
import { isSlotAvailable, selectRoundRobinHostLegacy } from "@/lib/availability";
import type { HostInput, SameTypeBooking } from "@/lib/availability/types";
import { hashToken } from "@/lib/ids";
import { type PublicHost, toEngineEvent } from "@/features/event-types/server/service";
import { type ScheduleView, scheduleForEventType, toScheduleInput } from "@/features/schedules/server/service";
import { ACTIVE, BookingFailure, MIN, validationWindow } from "./core";
import type { CreateBookingInput, HostPlan } from "./create";
import { loadHostInput } from "./host-data";

export type Occurrence = { start: number; end: number };

/**
 * Checks every occurrence for one host; later ones also see the earlier ones (limits, overlaps).
 * Returns the failure detail, or null when the host can take them all.
 */
export function checkOccurrences(
  input: CreateBookingInput,
  base: HostInput,
  occurrences: Occurrence[],
  rescheduleUid: string | undefined,
  external: HostInput["externalBusy"][],
): string | null {
  const engineEvent = toEngineEvent(input.eventType, input.durationMin);
  let host = base;
  for (const [i, o] of occurrences.entries()) {
    const check = isSlotAvailable(engineEvent, { ...host, externalBusy: external[i] ?? host.externalBusy }, o, { now: input.now, rescheduleUid });
    if (!check.ok) return occurrences.length > 1 ? `${check.reason}:${i + 1}` : check.reason;
    const planned: SameTypeBooking = { uid: `planned-${i}`, start: o.start, end: o.end, seatsTaken: 1 };
    const b = input.eventType;
    host = {
      ...host,
      bookings: [...host.bookings, { uid: planned.uid, start: o.start, end: o.end, bufferBeforeMin: b.bufferBeforeMinutes, bufferAfterMin: b.bufferAfterMinutes }],
      sameTypeBookings: [...(host.sameTypeBookings ?? []), planned],
    };
  }
  return null;
}

/** The organizer, every host who blocks the time, and why (round robin). */
export type Assignment = { organizer: PublicHost; hostIds: string[]; reason: string | null };

export type LoadedHost = { plan: HostPlan; schedule: ScheduleView; external: HostInput["externalBusy"][] };

/** Schedules and external calendars per host, read before taking any lock (no I/O under it). */
export async function loadPlans(
  db: Database,
  input: CreateBookingInput,
  plans: HostPlan[],
  occurrences: (tz: string) => Occurrence[],
): Promise<{ loaded: LoadedHost[]; occurrences: Occurrence[] }> {
  const schedules = await Promise.all(plans.map((p) => scheduleForEventType(db, p.host.id, p.scheduleId)));
  if (plans.some((p, i) => p.fixed && !schedules[i])) throw new BookingFailure("NO_SCHEDULE");
  const usable = plans.flatMap((plan, i) => (schedules[i] ? [{ plan, schedule: schedules[i] }] : []));
  if (!usable.length) throw new BookingFailure("NO_SCHEDULE");
  const planned = occurrences(usable[0].schedule.timeZone);
  const loaded: LoadedHost[] = await Promise.all(
    usable.map(async (u) => {
      const fn = input.hosts ? input.externalBusyFor?.(u.plan.host.id) : input.externalBusy;
      return { ...u, external: fn ? await Promise.all(planned.map((o) => fn(validationWindow(o.start)))) : [] };
    }),
  );
  return { loaded, occurrences: planned };
}

/**
 * Re-validates every host under the locks and assigns the booking (TEAM-004…007): every fixed
 * host must be free; with a pool, the round-robin selector picks one free pool host.
 */
export async function assign(tx: Tx, input: CreateBookingInput, hosts: LoadedHost[], occurrences: Occurrence[], rescheduleUid: string | undefined): Promise<Assignment> {
  const et = input.eventType;
  const engineEvent = toEngineEvent(et, input.durationMin);
  const span = { start: occurrences[0].start, end: occurrences.at(-1)!.end };
  const users = await tx.select({ id: user.id, disabledAt: user.disabledAt }).from(user).where(inArray(user.id, hosts.map((h) => h.plan.host.id)));
  const current = et.teamId ? await currentTeamHosts(tx, et.id, et.teamId) : null;
  // Re-checked under the locks: a host removed from the team (or the event type) meanwhile is out.
  const active = new Set(users.filter((u) => !u.disabledAt && (!current || current.has(u.id))).map((u) => u.id));
  const free = new Set<string>();
  let failure: string | null = null;
  for (const h of hosts) {
    if (!active.has(h.plan.host.id)) {
      // The account was disabled (deletion in progress) while we waited for the lock.
      if (h.plan.fixed) throw new BookingFailure("NOT_FOUND");
      continue;
    }
    const loaded = await loadHostInput(tx, {
      hostId: h.plan.host.id,
      schedule: toScheduleInput(h.schedule),
      window: span,
      now: input.now,
      ownHoldHash: input.holdToken ? hashToken(input.holdToken) : undefined,
      eventType: { id: et.id, limits: engineEvent.limits, seats: engineEvent.seats },
    });
    const why = checkOccurrences(input, loaded, occurrences, rescheduleUid, h.external);
    if (why === null) free.add(h.plan.host.id);
    else failure ??= why;
  }
  const fixed = hosts.filter((h) => h.plan.fixed);
  const pool = hosts.filter((h) => !h.plan.fixed);
  const blocked = fixed.find((h) => !free.has(h.plan.host.id));
  if (blocked || (pool.length && !pool.some((h) => free.has(h.plan.host.id)))) throw new BookingFailure("SLOT_UNAVAILABLE", failure ?? "booking_conflict");
  const fixedIds = fixed.map((h) => h.plan.host.id);
  const candidates = pool.filter((h) => free.has(h.plan.host.id));
  if (!candidates.length) return { organizer: fixed[0].plan.host, hostIds: fixedIds, reason: null };
  const counts = await countRecentBookings(tx, et.id, candidates.map((c) => c.plan.host.id), input.now - et.roundRobinWindowDays * 24 * 60 * MIN);
  const choice = selectRoundRobinHostLegacy(
    candidates.map((c) => ({ userId: c.plan.host.id, name: c.plan.host.name, weight: c.plan.weight, priority: c.plan.priority, recentBookings: counts.get(c.plan.host.id) ?? 0 })),
    et.roundRobinWindowDays,
  )!;
  const organizer = candidates.find((c) => c.plan.host.id === choice.userId)!.plan.host;
  return { organizer, hostIds: [organizer.id, ...fixedIds], reason: choice.reason };
}

/** Hosts of a team event type who are still members of the team. */
async function currentTeamHosts(tx: Tx, eventTypeId: string, teamId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ userId: eventTypeHost.userId })
    .from(eventTypeHost)
    .innerJoin(membership, and(eq(membership.userId, eventTypeHost.userId), eq(membership.teamId, teamId)))
    .where(eq(eventTypeHost.eventTypeId, eventTypeId));
  return new Set(rows.map((r) => r.userId));
}

/** Active bookings of this event type each candidate organizes, starting within the window (TEAM-005). */
export async function countRecentBookings(tx: DbOrTx, eventTypeId: string, hostIds: string[], since: number): Promise<Map<string, number>> {
  const rows = await tx
    .select({ organizerId: booking.organizerId, n: count() })
    .from(booking)
    .where(and(eq(booking.eventTypeId, eventTypeId), inArray(booking.organizerId, hostIds), inArray(booking.status, [...ACTIVE]), gte(booking.startAt, new Date(since))))
    .groupBy(booking.organizerId);
  return new Map(rows.map((r) => [r.organizerId, r.n]));
}
