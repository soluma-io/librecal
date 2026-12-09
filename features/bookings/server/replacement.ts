import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { booking, bookingHost, bookingReassignment, eventType, eventTypeHost, user } from "@/db/schema";
import { recordAudit } from "@/features/audit/server/record";
import { type AuditSource, sourceFields } from "@/features/audit/server/source";
import { type BookingRow, MIN } from "@/features/bookings/server/core";
import { toEngineEvent } from "@/features/event-types/server/service";
import { scheduleForEventType, toScheduleInput } from "@/features/schedules/server/service";
import { scheduleForTeamEventType } from "@/features/schedules/server/team-schedules";
import { isSlotAvailable, selectRoundRobinHost } from "@/lib/availability";
import type { RoundRobinChoice } from "@/lib/availability/round-robin";
import { newId } from "@/lib/ids";
import { limitScopesFor } from "./assign";
import { loadHostInput } from "./host-data";
import { roundRobinStats } from "./rr-counts";

/** A host's group id on an event type: `""` for the implicit group (no group). */
async function groupIdOf(tx: Tx, eventTypeId: string, userId: string): Promise<string> {
  const [h] = await tx.select({ groupId: eventTypeHost.groupId }).from(eventTypeHost).where(and(eq(eventTypeHost.eventTypeId, eventTypeId), eq(eventTypeHost.userId, userId)));
  return h?.groupId ?? "";
}

/**
 * A free round-robin pool host for the booking's exact time, or null. Only hosts of the leaving
 * host's group are considered (TEAM-014): `groupOf` is that group's id (`""` = the implicit
 * group); left out, it is the group of the booking's organizer.
 */
export async function findReplacement(tx: Tx, row: BookingRow, opts: { exclude: string[]; now: number; groupOf?: string }): Promise<RoundRobinChoice | null> {
  const { exclude, now } = opts;
  const [et] = await tx.select().from(eventType).where(eq(eventType.id, row.eventTypeId));
  if (!et || et.schedulingType !== "round_robin") return null;
  const group = opts.groupOf ?? (await groupIdOf(tx, et.id, row.organizerId));
  const pool = await tx
    .select({ userId: eventTypeHost.userId, weight: eventTypeHost.weight, priority: eventTypeHost.priority, scheduleId: eventTypeHost.scheduleId, name: user.name })
    .from(eventTypeHost)
    .innerJoin(user, eq(user.id, eventTypeHost.userId))
    .where(and(eq(eventTypeHost.eventTypeId, et.id), eq(eventTypeHost.isFixed, false), group ? eq(eventTypeHost.groupId, group) : isNull(eventTypeHost.groupId), ...exclude.map((id) => sql`${eventTypeHost.userId} <> ${id}`)));
  if (!pool.length) return null;
  const slot = { start: row.startAt.getTime(), end: row.endAt.getTime() };
  // The booking's time is settled: only whether this host can take it matters, not which time
  // of the day it is.
  const engineEvent = { ...toEngineEvent(et, (slot.end - slot.start) / MIN), minNoticeMin: 0, onlyFirstSlot: false };
  const common = await scheduleForTeamEventType(tx, et); // TEAM-016
  const free = [];
  for (const p of pool) {
    const sched = common ?? (await scheduleForEventType(tx, p.userId, p.scheduleId));
    if (!sched) continue;
    const input = await loadHostInput(tx, { hostId: p.userId, schedule: toScheduleInput(sched), window: slot, now, eventType: { id: et.id, limits: engineEvent.limits }, scopes: await limitScopesFor(tx, p.userId, et) });
    // The booking being moved must not count against its own limits.
    if (isSlotAvailable(engineEvent, input, slot, { now, rescheduleUid: row.uid }).ok) free.push(p);
  }
  if (!free.length) return null;
  const stats = await roundRobinStats(tx, et, free.map((f) => f.userId), now);
  return selectRoundRobinHost(
    free.map((f) => ({ userId: f.userId, name: f.name, weight: f.weight, priority: f.priority, ...stats.candidates.get(f.userId)! })),
    stats.options,
  );
}

/** `source` is the request's audit source (ADM-010); without it the audit event names the bare actor id. */
export type ReassignmentHistory = { kind: "manual" | "automatic" | "member_removed"; actorId: string | null; reason: string | null; source?: AuditSource };

/**
 * Hands a booking from one host to another: the new host blocks the same range, the organizer
 * changes (unless `keepOrganizer`: a non-organizer group host was swapped), the sequence goes up and a `booking_reassignment` row records it,
 * with its `booking.reassigned` audit event (ADM-010). It calls no hooks.
 */
export async function swapOrganizer(
  tx: Tx,
  row: BookingRow,
  from: string,
  to: string,
  assignmentReason: string | null,
  history: ReassignmentHistory,
  opts: { keepOrganizer?: boolean } = {},
): Promise<BookingRow> {
  const [mine] = await tx.select().from(bookingHost).where(and(eq(bookingHost.bookingId, row.id), eq(bookingHost.userId, from)));
  await tx.delete(bookingHost).where(and(eq(bookingHost.bookingId, row.id), eq(bookingHost.userId, from)));
  // The exclusion constraint still guards against a double booking here.
  await tx.insert(bookingHost).values({ bookingId: row.id, userId: to, blockedStart: mine.blockedStart, blockedEnd: mine.blockedEnd, active: true });
  const [next] = await tx.update(booking).set(opts.keepOrganizer ? { sequence: row.sequence + 1 } : { organizerId: to, sequence: row.sequence + 1, assignmentReason }).where(eq(booking.id, row.id)).returning();
  await tx.insert(bookingReassignment).values({ id: newId(), bookingId: row.id, fromUserId: from, toUserId: to, actorId: history.actorId, kind: history.kind, reason: history.reason });
  const source = history.source ?? { actor: history.actorId ? { id: history.actorId } : null };
  await recordAudit(tx, {
    action: "booking.reassigned",
    ...sourceFields(source),
    target: { type: "booking", id: row.id, label: row.title },
    data: { fromUserId: from, toUserId: to, kind: history.kind, reason: history.reason, ...(source.viaApp && { viaApp: true }) },
  });
  return next;
}
