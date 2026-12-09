import { and, asc, desc, eq, gt, gte, inArray, lt, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db/client";
import { booking, bookingHost, eventType, team, user } from "@/db/schema";
import { bookingListQuery, decodeCursor, encodeCursor, serializeBooking } from "@/features/api/server/bookings";
import { TeamError } from "@/features/teams/server/access";
import { actorOf } from "@/features/api/server/route-kit";
import { isAdmin, type TeamActor, requireTeamFor } from "@/features/teams/server/actor";
import type { ApiCaller } from "@/lib/api/auth";
import { fail, issues, ok } from "@/lib/api/respond";
import { isHostOf } from "./core";
import { markNoShow, type NoShowInput } from "./decisions";
import { enrichBookingRows, type HostBooking, type HostBookingFilter, tabWhere } from "./service";
import { bookingTeamOn } from "./booking-team";

/** Team bookings for admins and the team's managers (TEAM-013): every booking of the team's event types. */

/** The team's own event types, and managed copies whose template belongs to the team. */
export function teamBookingWhere(teamId: string): SQL {
  return sql`EXISTS (SELECT 1 FROM event_type et LEFT JOIN event_type p ON p.id = et.parent_id WHERE et.id = ${booking.eventTypeId} AND (et.team_id = ${teamId} OR p.team_id = ${teamId}))`;
}

export type TeamBookingFilter = Omit<HostBookingFilter, "team"> & { memberId?: string };

function filterWhere(teamId: string, filter: Omit<TeamBookingFilter, "tab">) {
  return and(
    teamBookingWhere(teamId),
    filter.memberId ? isHostOf(filter.memberId) : undefined,
    filter.eventTypeId ? eq(booking.eventTypeId, filter.eventTypeId) : undefined,
    filter.from !== undefined ? gte(booking.startAt, new Date(filter.from)) : undefined,
    filter.to !== undefined ? lt(booking.startAt, new Date(filter.to)) : undefined,
  );
}

const selection = {
  booking,
  eventTitle: eventType.title,
  teamName: team.name,
  disableRescheduling: eventType.disableRescheduling,
  seatsPerSlot: eventType.seatsPerSlot,
  cancellationReasonRequired: eventType.cancellationReasonRequired,
  schedulingType: eventType.schedulingType,
  organizerName: user.name,
};

/** A host of a team booking, for the row's quiet line and the sheet. */
export type BookingHostName = { id: string; name: string };

export type TeamBooking = HostBooking & {
  organizerName: string;
  /** Every host, the organizer first, then co-hosts by name. */
  hosts: BookingHostName[];
  canReassign: boolean;
};

/** The hosts of each booking, the organizer first (collective co-hosts after, by name). */
async function hostsOf(db: Database, rows: { id: string; organizerId: string; organizerName: string }[]): Promise<Map<string, BookingHostName[]>> {
  const ids = rows.map((r) => r.id);
  const found = ids.length
    ? await db
        .select({ bookingId: bookingHost.bookingId, id: user.id, name: user.name })
        .from(bookingHost)
        .innerJoin(user, eq(user.id, bookingHost.userId))
        .where(inArray(bookingHost.bookingId, ids))
    : [];
  return new Map(
    rows.map((r) => {
      const others = found
        .filter((h) => h.bookingId === r.id && h.id !== r.organizerId)
        .map((h) => ({ id: h.id, name: h.name }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
      return [r.id, [{ id: r.organizerId, name: r.organizerName }, ...others]];
    }),
  );
}

/** The event type has a non-fixed host besides the organizer who is in its team: someone to reassign to. */
const otherPoolHost = () =>
  sql<boolean>`exists (select 1 from event_type_host eth join membership m on m.user_id = eth.user_id and m.team_id = ${eventType.teamId} where eth.event_type_id = ${booking.eventTypeId} and not eth.is_fixed and eth.user_id <> ${booking.organizerId})`;

/**
 * Any booking of the server, by uid, for an administrator (Settings > Payments opens the booking of
 * a payment to review, PAY-003): what its sheet shows, with its hosts. Null for anyone else, so a
 * uid tells a non-administrator nothing. Read-only: the sheet offers none of the hosts' actions.
 */
export async function findBookingForAdmin(db: Database, actor: TeamActor, uid: string): Promise<TeamBooking | null> {
  if (!isAdmin(actor)) return null;
  const rows = await db
    .select(selection)
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .innerJoin(user, eq(user.id, booking.organizerId))
    .leftJoin(team, bookingTeamOn())
    .where(eq(booking.uid, uid))
    .limit(1);
  if (!rows.length) return null;
  const [enriched, hosts] = await Promise.all([
    enrichBookingRows(db, rows),
    hostsOf(db, rows.map((r) => ({ id: r.booking.id, organizerId: r.booking.organizerId, organizerName: r.organizerName }))),
  ]);
  return { ...enriched[0], organizerName: rows[0].organizerName, hosts: hosts.get(rows[0].booking.id) ?? [], canReassign: false };
}

export async function listTeamBookings(
  db: Database,
  actor: TeamActor,
  teamId: string,
  filter: TeamBookingFilter,
): Promise<TeamBooking[]> {
  await requireTeamFor(db, actor, teamId, "manage");
  const now = new Date(filter.now);
  const rows = await db
    .select({ ...selection, otherPoolHost: otherPoolHost() })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .innerJoin(user, eq(user.id, booking.organizerId))
    .leftJoin(team, bookingTeamOn())
    .where(and(filterWhere(teamId, filter), tabWhere(filter.tab, now)))
    .orderBy(filter.tab === "upcoming" || filter.tab === "unconfirmed" ? asc(booking.startAt) : desc(booking.startAt))
    .limit(200);
  const [enriched, hosts] = await Promise.all([
    enrichBookingRows(db, rows),
    hostsOf(db, rows.map((r) => ({ id: r.booking.id, organizerId: r.booking.organizerId, organizerName: r.organizerName }))),
  ]);
  return enriched.map((b, i) => ({
    ...b,
    organizerName: rows[i].organizerName,
    hosts: hosts.get(b.id) ?? [],
    // ceiling: a round-robin booking that has not started; the reassignment service owns the exact rule.
    canReassign:
      rows[i].schedulingType === "round_robin" &&
      rows[i].otherPoolHost &&
      (b.status === "accepted" || b.status === "pending") &&
      b.startAt.getTime() > filter.now,
  }));
}

/** BKG-013 for whoever runs the team (TEAM-013): a no-show mark on any booking of the team's event types. */
export async function setTeamNoShow(db: Database, input: NoShowInput & { actor: TeamActor; teamId: string }): Promise<void> {
  await requireTeamFor(db, input.actor, input.teamId, "manage");
  await markNoShow(db, teamBookingWhere(input.teamId), input);
}

export async function countTeamBookings(
  db: Database,
  actor: TeamActor,
  teamId: string,
  filter: Omit<TeamBookingFilter, "tab">,
): Promise<{ upcoming: number; unconfirmed: number }> {
  await requireTeamFor(db, actor, teamId, "manage");
  const now = new Date(filter.now);
  const [row] = await db
    .select({
      upcoming: sql<number>`count(*) FILTER (WHERE ${tabWhere("upcoming", now)})`.mapWith(Number),
      unconfirmed: sql<number>`count(*) FILTER (WHERE ${tabWhere("unconfirmed", now)})`.mapWith(Number),
    })
    .from(booking)
    .where(and(filterWhere(teamId, filter), gte(booking.endAt, now)));
  return { upcoming: row?.upcoming ?? 0, unconfirmed: row?.unconfirmed ?? 0 };
}

// ---------------------------------------------------------------------------- REST API

export const teamBookingQuery = bookingListQuery.extend({ member: z.string().min(1).max(64).optional() }).strict();

/** GET /api/v1/teams/{id}/bookings: the team's bookings in start order with a cursor (the team's managers). */
export async function handleTeamBookings(
  request: Request,
  db: Database,
  caller: ApiCaller,
  teamId: string,
  ctx: { appUrl: string; meetingServerName: string | null; now?: number },
): Promise<Response> {
  const parsed = teamBookingQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return fail(request, "validation_failed", "Invalid query.", { details: issues(parsed.error) });
  const query = parsed.data;
  const after = query.cursor ? decodeCursor(query.cursor) : null;
  if (query.cursor && !after) return fail(request, "validation_failed", "Invalid cursor.");
  try {
    await requireTeamFor(db, actorOf(caller), teamId, "manage");
  } catch (error) {
    if (error instanceof TeamError) {
      return error.code === "FORBIDDEN" ? fail(request, "forbidden", "Your role in this team doesn't allow that.") : fail(request, "not_found", "No such team.");
    }
    throw error;
  }
  const rows = await db
    .select(selection)
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .innerJoin(user, eq(user.id, booking.organizerId))
    .leftJoin(team, bookingTeamOn())
    .where(
      and(
        filterWhere(teamId, { now: ctx.now ?? Date.now(), memberId: query.member }),
        query.status ? inArray(booking.status, query.status) : undefined,
        query.from !== undefined ? gte(booking.endAt, new Date(query.from)) : undefined,
        query.to !== undefined ? lt(booking.startAt, new Date(query.to)) : undefined,
        query.updatedSince !== undefined ? gt(booking.updatedAt, new Date(query.updatedSince)) : undefined,
        after ? or(gt(booking.startAt, after.start), and(eq(booking.startAt, after.start), gt(booking.id, after.id))) : undefined,
      ),
    )
    .orderBy(asc(booking.startAt), asc(booking.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const enriched = await enrichBookingRows(db, page);
  const data = enriched.map((b, i) =>
    serializeBooking(
      page[i].booking,
      { eventTitle: b.eventTitle, teamName: b.teamName, attendees: b.attendees, questionLabels: b.questionLabels, policy: { disableRescheduling: page[i].disableRescheduling, seatsPerSlot: page[i].seatsPerSlot }, payment: b.payment },
      ctx,
    ),
  );
  const nextCursor = rows.length > query.limit && last ? encodeCursor(last.booking.startAt, last.booking.id) : null;
  return ok(request, data, { meta: { nextCursor, limit: query.limit } });
}
