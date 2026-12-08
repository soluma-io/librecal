import { and, asc, count, eq, gte, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { booking, eventType, eventTypeHost, eventTypeLocation, membership, team, user } from "@/db/schema";
import { ACTIVE, isHostOf } from "@/features/bookings/server/core";
import { weekWindow } from "@/features/dashboard/overview";
import { type TeamActor, isAdmin } from "@/features/teams/server/actor";
import type { EventTypeLocationView } from "./service";

/**
 * Lean queries for the event types list page: this week's bookings per event type and the team
 * event types of the host's teams. All are scoped to the signed-in user.
 */

/** Active bookings the host attends this week (in their time zone), keyed by event type id. */
export async function countWeekBookings(
  db: Database,
  hostId: string,
  options: { now: number; timeZone: string; weekStart: number },
): Promise<Record<string, number>> {
  const window = weekWindow(options.now, options.timeZone, options.weekStart);
  const rows = await db
    .select({ eventTypeId: booking.eventTypeId, n: count() })
    .from(booking)
    .where(
      and(
        isHostOf(hostId),
        inArray(booking.status, [...ACTIVE]),
        gte(booking.startAt, new Date(window.start)),
        lt(booking.startAt, new Date(window.end)),
      ),
    )
    .groupBy(booking.eventTypeId);
  return Object.fromEntries(rows.map((r) => [r.eventTypeId, r.n]));
}

/**
 * Active bookings of the listed team event types this week (in the viewer's time zone), keyed by event
 * type id. Someone who runs the team counts all of a type's bookings, a member who only hosts it the
 * ones they host. A managed event type counts the bookings of the members' copies.
 */
export async function countTeamWeekBookings(
  db: Database,
  viewerId: string,
  types: readonly { id: string; canEdit: boolean }[],
  options: { now: number; timeZone: string; weekStart: number },
): Promise<Record<string, number>> {
  if (!types.length) return {};
  const window = weekWindow(options.now, options.timeZone, options.weekStart);
  const managed = types.filter((t) => t.canEdit).map((t) => t.id);
  const hosted = types.filter((t) => !t.canEdit).map((t) => t.id);
  const typeId = sql<string>`coalesce(${eventType.parentId}, ${eventType.id})`;
  const rows = await db
    .select({ eventTypeId: typeId, n: count() })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .where(
      and(
        or(
          managed.length ? or(inArray(eventType.id, managed), inArray(eventType.parentId, managed)) : undefined,
          hosted.length ? and(inArray(eventType.id, hosted), isHostOf(viewerId)) : undefined,
        ),
        inArray(booking.status, [...ACTIVE]),
        gte(booking.startAt, new Date(window.start)),
        lt(booking.startAt, new Date(window.end)),
      ),
    )
    .groupBy(typeId);
  return Object.fromEntries(rows.map((r) => [r.eventTypeId, r.n]));
}

export type MyTeamEventType = {
  id: string;
  teamId: string;
  teamName: string;
  /** The booking page is /team/{teamSlug}/{slug}. */
  teamSlug: string;
  slug: string;
  title: string;
  schedulingType: "collective" | "round_robin" | "managed";
  durationMinutes: number;
  enabled: boolean;
  hidden: boolean;
  /** In the order the booker sees them. */
  locations: EventTypeLocationView[];
  /** Admins and the team's managers open the event type; a host sees it read only. */
  canEdit: boolean;
  isHost: boolean;
  hosts: string[];
};

/**
 * Team event types of every team the person belongs to, by team name then the team's order: all of
 * them in the teams they run (as a manager, or as an admin), elsewhere the ones they host.
 */
export async function listMyTeamEventTypes(db: Database, viewer: TeamActor): Promise<MyTeamEventType[]> {
  const userId = viewer.id;
  const admin = isAdmin(viewer);
  const rows = await db
    .select({
      id: eventType.id,
      teamId: team.id,
      teamName: team.name,
      teamSlug: team.slug,
      slug: eventType.slug,
      title: eventType.title,
      schedulingType: eventType.schedulingType,
      durationMinutes: eventType.durationMinutes,
      enabled: eventType.enabled,
      hidden: eventType.hidden,
      isManager: membership.isManager,
    })
    .from(eventType)
    .innerJoin(team, eq(team.id, eventType.teamId))
    .innerJoin(membership, and(eq(membership.teamId, eventType.teamId), eq(membership.userId, userId)))
    .where(isNotNull(eventType.teamId))
    .orderBy(asc(team.name), asc(eventType.position), asc(eventType.createdAt));
  const ids = rows.map((r) => r.id);
  const [hosts, locations] = ids.length
    ? await Promise.all([
        db
          .select({ eventTypeId: eventTypeHost.eventTypeId, userId: user.id, name: user.name })
          .from(eventTypeHost)
          .innerJoin(user, eq(user.id, eventTypeHost.userId))
          .where(inArray(eventTypeHost.eventTypeId, ids))
          .orderBy(asc(eventTypeHost.position)),
        db
          .select({ eventTypeId: eventTypeLocation.eventTypeId, kind: eventTypeLocation.kind, value: eventTypeLocation.value })
          .from(eventTypeLocation)
          .where(inArray(eventTypeLocation.eventTypeId, ids))
          .orderBy(asc(eventTypeLocation.position)),
      ])
    : [[], []];
  return rows.flatMap(({ isManager, schedulingType, ...r }) => {
    const mine = hosts.filter((h) => h.eventTypeId === r.id);
    const canEdit = admin || isManager;
    const isHost = mine.some((h) => h.userId === userId);
    if (!canEdit && !isHost) return [];
    const places = locations
      .filter((l) => l.eventTypeId === r.id)
      // Older rows store a bare "phone": the host calls.
      .map((l): EventTypeLocationView => ({ kind: l.kind === "phone" ? "phone_host" : l.kind, value: l.value }));
    return [
      { ...r, schedulingType: schedulingType ?? "collective", canEdit, isHost, hosts: mine.map((h) => h.name), locations: places },
    ];
  });
}
