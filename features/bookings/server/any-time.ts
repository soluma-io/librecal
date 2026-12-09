import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { eventTypeHost } from "@/db/schema";
import type { EventTypeView } from "@/features/event-types/server/service";
import { type TeamActor, mayTeam } from "@/features/teams/server/actor";
import type { EventTypeInput, HostInput, Weekday } from "@/lib/availability/types";

const WEEK: Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/**
 * BKG-017: the availability a host sees when they book any time. Lifts working hours, date
 * overrides, out of office, minimum notice, the horizon, booking limits (the event type's and
 * the host's scoped ones) and "only the first slot of the day". Bookings, buffers, holds, seats and
 * external busy times stay as they are.
 */
export function openAvailability(event: EventTypeInput, host: HostInput): { event: EventTypeInput; host: HostInput } {
  const { limits: _limits, ...rest } = event;
  return {
    event: { ...rest, minNoticeMin: 0, horizon: { type: "unlimited" }, onlyFirstSlot: false },
    host: {
      ...host,
      schedule: { timeZone: host.schedule.timeZone, rules: WEEK.map((weekday) => ({ weekday, start: "00:00", end: "00:00" })), overrides: [] },
      ooo: [],
      limitScopes: [],
    },
  };
}

/**
 * Who may book any time: the owner of a personal event type, one of its hosts, or an admin or
 * manager of its team. A team event type's `ownerUserId` is only who created it, and grants nothing.
 */
export async function mayBookAnyTime(
  db: DbOrTx,
  et: Pick<EventTypeView, "id" | "ownerUserId" | "teamId">,
  actor: TeamActor,
): Promise<boolean> {
  const actorId = actor.id;
  if (!et.teamId && et.ownerUserId === actorId) return true;
  const [host] = await db.select({ id: eventTypeHost.userId }).from(eventTypeHost).where(and(eq(eventTypeHost.eventTypeId, et.id), eq(eventTypeHost.userId, actorId)));
  if (host) return true;
  return et.teamId ? mayTeam(db, actor, et.teamId, "manage") : false;
}
