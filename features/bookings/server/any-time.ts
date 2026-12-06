import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { eventTypeHost } from "@/db/schema";
import type { EventTypeView } from "@/features/event-types/server/service";
import { roleIn } from "@/features/teams/server/access";
import { atLeast } from "@/features/teams/roles";
import type { EventTypeInput, HostInput, Weekday } from "@/lib/availability/types";

const WEEK: Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/**
 * BKG-017: the availability a host sees when they book any time. Lifts working hours, date
 * overrides, out of office, minimum notice, the horizon and booking limits (the event type's and
 * the host's scoped ones). Bookings, buffers, holds, seats and external busy times stay as they are.
 */
export function openAvailability(event: EventTypeInput, host: HostInput): { event: EventTypeInput; host: HostInput } {
  const { limits: _limits, ...rest } = event;
  return {
    event: { ...rest, minNoticeMin: 0, horizon: { type: "unlimited" } },
    host: {
      ...host,
      schedule: { timeZone: host.schedule.timeZone, rules: WEEK.map((weekday) => ({ weekday, start: "00:00", end: "00:00" })), overrides: [] },
      ooo: [],
      limitScopes: [],
    },
  };
}

/** Who may book any time: the event type's owner, one of its hosts, or an admin of its team. */
export async function mayBookAnyTime(db: DbOrTx, et: Pick<EventTypeView, "id" | "ownerUserId" | "teamId">, actorId: string): Promise<boolean> {
  if (et.ownerUserId === actorId) return true;
  const [host] = await db.select({ id: eventTypeHost.userId }).from(eventTypeHost).where(and(eq(eventTypeHost.eventTypeId, et.id), eq(eventTypeHost.userId, actorId)));
  if (host) return true;
  const role = et.teamId ? await roleIn(db, actorId, et.teamId) : null;
  return role !== null && atLeast(role, "admin");
}
