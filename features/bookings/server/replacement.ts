import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { booking, bookingHost, bookingReassignment, eventType, eventTypeHost, user } from "@/db/schema";
import { type BookingRow, MIN } from "@/features/bookings/server/core";
import { toEngineEvent } from "@/features/event-types/server/service";
import { scheduleForEventType, toScheduleInput } from "@/features/schedules/server/service";
import { isSlotAvailable, selectRoundRobinHostLegacy } from "@/lib/availability";
import type { RoundRobinChoice } from "@/lib/availability/round-robin";
import { newId } from "@/lib/ids";
import { countRecentBookings } from "./assign";
import { loadHostInput } from "./host-data";

/** A free round-robin pool host for the booking's exact time, or null. */
export async function findReplacement(tx: Tx, row: BookingRow, opts: { exclude: string[]; now: number }): Promise<RoundRobinChoice | null> {
  const { exclude, now } = opts;
  const [et] = await tx.select().from(eventType).where(eq(eventType.id, row.eventTypeId));
  if (!et || et.schedulingType !== "round_robin") return null;
  const pool = await tx
    .select({ userId: eventTypeHost.userId, weight: eventTypeHost.weight, priority: eventTypeHost.priority, scheduleId: eventTypeHost.scheduleId, name: user.name })
    .from(eventTypeHost)
    .innerJoin(user, eq(user.id, eventTypeHost.userId))
    .where(and(eq(eventTypeHost.eventTypeId, et.id), eq(eventTypeHost.isFixed, false), ...exclude.map((id) => sql`${eventTypeHost.userId} <> ${id}`)));
  if (!pool.length) return null;
  const slot = { start: row.startAt.getTime(), end: row.endAt.getTime() };
  const engineEvent = { ...toEngineEvent(et, (slot.end - slot.start) / MIN), minNoticeMin: 0 };
  const free = [];
  for (const p of pool) {
    const sched = await scheduleForEventType(tx, p.userId, p.scheduleId);
    if (!sched) continue;
    const input = await loadHostInput(tx, { hostId: p.userId, schedule: toScheduleInput(sched), window: slot, now, eventType: { id: et.id, limits: engineEvent.limits } });
    // The booking being moved must not count against its own limits.
    if (isSlotAvailable(engineEvent, input, slot, { now, rescheduleUid: row.uid }).ok) free.push(p);
  }
  if (!free.length) return null;
  const counts = await countRecentBookings(tx, et.id, free.map((f) => f.userId), now - et.roundRobinWindowDays * 24 * 60 * MIN);
  return selectRoundRobinHostLegacy(
    free.map((f) => ({ userId: f.userId, name: f.name, weight: f.weight, priority: f.priority, recentBookings: counts.get(f.userId) ?? 0 })),
    et.roundRobinWindowDays,
  );
}

export type ReassignmentHistory = { kind: "manual" | "automatic" | "member_removed"; actorId: string | null; reason: string | null };

/**
 * Hands a booking from one host to another: the new host blocks the same range, the organizer
 * changes, the sequence goes up and a `booking_reassignment` row records it. It calls no hooks.
 */
export async function swapOrganizer(tx: Tx, row: BookingRow, from: string, to: string, assignmentReason: string | null, history: ReassignmentHistory): Promise<BookingRow> {
  const [mine] = await tx.select().from(bookingHost).where(and(eq(bookingHost.bookingId, row.id), eq(bookingHost.userId, from)));
  await tx.delete(bookingHost).where(and(eq(bookingHost.bookingId, row.id), eq(bookingHost.userId, from)));
  // The exclusion constraint still guards against a double booking here.
  await tx.insert(bookingHost).values({ bookingId: row.id, userId: to, blockedStart: mine.blockedStart, blockedEnd: mine.blockedEnd, active: true });
  const [next] = await tx.update(booking).set({ organizerId: to, sequence: row.sequence + 1, assignmentReason }).where(eq(booking.id, row.id)).returning();
  await tx.insert(bookingReassignment).values({ id: newId(), bookingId: row.id, fromUserId: from, toUserId: to, actorId: history.actorId, kind: history.kind, reason: history.reason });
  return next;
}
