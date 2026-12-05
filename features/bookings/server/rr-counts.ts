import { and, count, eq, gte, inArray, lt, max, type SQL } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { booking, bookingHost, eventTypeHost, routingFormResponse, user } from "@/db/schema";
import type { EventTypeRow } from "@/features/event-types/server/service";
import { periodKey } from "@/lib/availability/limits";
import { newHostCredit, type RoundRobinOptions } from "@/lib/availability/round-robin";
import { addDays, type LocalDate, wallToUtc } from "@/lib/availability/tz";
import { ACTIVE, MIN } from "./core";

export type RoundRobinStats = {
  candidates: Map<string, { recentBookings: number; lastBookedAt: number | null; creditedBookings: number }>;
  options: RoundRobinOptions;
};

type Period = { start: number; end: number | null; label: string };

/** Local calendar date a `periodKey` names ("2026-10-05" for day and week, "2026-10" for month). */
function keyToDate(key: string): LocalDate {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day: day ?? 1 };
}

/**
 * The counting period (TEAM-015). `rolling` looks back `roundRobinWindowDays` with no end; day,
 * week and month run from local midnight to the next period's midnight in the time zone of the
 * event type owner's profile (ADR-0011).
 */
function periodOf(et: EventTypeRow, ownerTimeZone: string, now: number): Period {
  const reset = et.roundRobinReset;
  if (reset === "rolling")
    return {
      start: now - et.roundRobinWindowDays * 24 * 60 * MIN,
      end: null,
      label: `in the last ${et.roundRobinWindowDays} days`,
    };
  const first = keyToDate(periodKey(now, ownerTimeZone, reset));
  const next =
    reset === "month"
      ? { year: first.month === 12 ? first.year + 1 : first.year, month: (first.month % 12) + 1, day: 1 }
      : addDays(first, reset === "week" ? 7 : 1);
  const label = reset === "day" ? "today" : reset === "week" ? "this week" : "this month";
  return { start: wallToUtc(first, 0, ownerTimeZone), end: wallToUtc(next, 0, ownerTimeZone), label };
}

/**
 * Per-host round-robin load for the free pool hosts `hostIds` (TEAM-015): the number of their
 * `booking_host` rows on active bookings of this event type inside the counting period, the latest
 * such booking's creation time, and the new-host credit. Callers hand the result to
 * `selectRoundRobinHost`.
 */
export async function roundRobinStats(
  db: DbOrTx,
  et: EventTypeRow,
  hostIds: string[],
  now: number,
  options: { queueKey?: string | null } = {},
): Promise<RoundRobinStats> {
  const [owner] = await db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, et.ownerUserId));
  const period = periodOf(et, owner?.timeZone ?? "UTC", now);
  const rrOptions: RoundRobinOptions = {
    ordering: et.roundRobinOrdering,
    weightsEnabled: et.roundRobinWeightsEnabled,
    periodLabel: period.label,
  };
  const clock = et.roundRobinBasis === "created" ? booking.createdAt : booking.startAt;
  const inPeriod: SQL[] = [
    eq(booking.eventTypeId, et.id),
    inArray(booking.status, [...ACTIVE]),
    gte(clock, new Date(period.start)),
    ...(period.end === null ? [] : [lt(clock, new Date(period.end))]),
    ...(et.roundRobinIncludeNoShows ? [] : [eq(booking.hostNoShow, false)]),
    // RTE-007: a virtual queue counts only the bookings that came through its route and value.
    ...(options.queueKey
      ? [inArray(booking.routingFormResponseId, db.select({ id: routingFormResponse.id }).from(routingFormResponse).where(eq(routingFormResponse.queueKey, options.queueKey)))]
      : []),
  ];

  const rows = hostIds.length
    ? await db
        .select({ userId: bookingHost.userId, n: count(), last: max(booking.createdAt) })
        .from(bookingHost)
        .innerJoin(booking, eq(booking.id, bookingHost.bookingId))
        .where(and(inArray(bookingHost.userId, hostIds), eq(bookingHost.active, true), ...inPeriod))
        .groupBy(bookingHost.userId)
    : [];
  const byHost = new Map(rows.map((r) => [r.userId, r]));
  const credits = et.roundRobinAdjustNewHosts
    ? await newHostCredits(db, et, hostIds, inPeriod, period.start)
    : new Map<string, number>();

  return {
    candidates: new Map(
      hostIds.map((id) => [
        id,
        {
          recentBookings: byHost.get(id)?.n ?? 0,
          lastBookedAt: byHost.get(id)?.last?.getTime() ?? null,
          creditedBookings: credits.get(id) ?? 0,
        },
      ]),
    ),
    options: rrOptions,
  };
}

/** Credit for pool hosts added after the period began: their fair share of the period's bookings. */
async function newHostCredits(
  db: DbOrTx,
  et: EventTypeRow,
  hostIds: string[],
  inPeriod: SQL[],
  periodStart: number,
): Promise<Map<string, number>> {
  const pool = await db
    .select({ userId: eventTypeHost.userId, weight: eventTypeHost.weight, addedAt: eventTypeHost.addedAt })
    .from(eventTypeHost)
    .where(and(eq(eventTypeHost.eventTypeId, et.id), eq(eventTypeHost.isFixed, false)));
  const joined = pool.filter((p) => hostIds.includes(p.userId) && p.addedAt.getTime() > periodStart);
  if (!joined.length) return new Map();
  const [{ total }] = await db
    .select({ total: count() })
    .from(booking)
    .where(and(...inPeriod));
  const sumWeights = pool.reduce((s, p) => s + p.weight, 0);
  return new Map(joined.map((p) => [p.userId, newHostCredit(total, p.weight, sumWeights)]));
}
