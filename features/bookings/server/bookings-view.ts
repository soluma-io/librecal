import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { eventType, eventTypeHost, team } from "@/db/schema";
import { listEventTypes } from "@/features/event-types/server/service";
import { TeamError } from "@/features/teams/server/access";
import { isAdmin, sessionActor } from "@/features/teams/server/actor";
import { listTeamEventTypes } from "@/features/teams/server/event-types";
import { listMyTeams } from "@/features/teams/server/service";
import { type TeamFilterOption, teamFilterOptions } from "../team-view";
import { countHostBookings, type HostBooking, type HostBookingFilter, listHostBookings } from "./service";
import { countTeamBookings, listTeamBookings, type TeamBooking } from "./team-list";

/** What the Bookings page shows the signed-in person for its tab and filters. */
export type BookingsView = {
  /** A team view's rows carry their hosts; the person's own rows do not need them. */
  bookings: (HostBooking | TeamBooking)[];
  /** The tabs' counts: the person's whole lists, or in a team view the team's. */
  counts: { upcoming: number; unconfirmed: number };
  teams: TeamFilterOption[];
  eventTypes: { id: string; title: string }[];
  /** The team view of a team the person runs: every host's bookings of that team. */
  allHosts: boolean;
  /** The event type filter in effect: one in `eventTypes`, else none. */
  eventTypeId?: string;
};

/** Only an event type the view offers narrows it; another (say, picked in a different view) is ignored. */
const known = (eventTypes: { id: string }[], id: string | undefined) => (id && eventTypes.some((et) => et.id === id) ? id : undefined);

/**
 * The Bookings page's data. Always the signed-in person acting for themselves (a session, never an app),
 * so an admin's rights apply. Choosing a team the person runs lists every host's bookings of it; any other
 * team narrows the person's own bookings, as before.
 */
export async function loadBookingsView(db: Database, person: { id: string; role?: string | null }, filter: HostBookingFilter): Promise<BookingsView> {
  const actor = sessionActor(person);
  const [mine, every] = await Promise.all([
    listMyTeams(db, person.id),
    isAdmin(actor) ? db.select({ id: team.id, name: team.name }).from(team).orderBy(asc(team.name)) : null,
  ]);
  const teams = teamFilterOptions(mine, every);
  const chosen = filter.team ? teams.find((t) => t.id === filter.team) : undefined;
  if (chosen?.allHosts) {
    try {
      const { tab, from, to, now } = filter;
      const eventTypes = (await listTeamEventTypes(db, actor, chosen.id)).map(pick);
      const eventTypeId = known(eventTypes, filter.eventTypeId);
      const [bookings, counts] = await Promise.all([
        listTeamBookings(db, actor, chosen.id, { tab, eventTypeId, from, to, now }),
        // As in the person's own view, a filter narrows the list, not the tabs' counts.
        countTeamBookings(db, actor, chosen.id, { now }),
      ]);
      return { bookings, counts, teams, eventTypes, allHosts: true, eventTypeId };
    } catch (error) {
      // The person stopped running the team since the options were read: their own bookings, as below.
      if (!(error instanceof TeamError)) throw error;
    }
  }
  const [personal, hosted] = await Promise.all([listEventTypes(db, person.id), hostedTeamEventTypes(db, person.id)]);
  const eventTypes = [...personal.map(pick), ...hosted];
  const eventTypeId = known(eventTypes, filter.eventTypeId);
  const [bookings, counts] = await Promise.all([
    listHostBookings(db, person.id, { ...filter, eventTypeId }),
    countHostBookings(db, person.id, { now: filter.now }),
  ]);
  return { bookings, counts, teams, eventTypes, allHosts: false, eventTypeId };
}

const pick = (et: { id: string; title: string }) => ({ id: et.id, title: et.title });

/** The team event types the person hosts (their bookings of those are in their own list too), by title. */
async function hostedTeamEventTypes(db: Database, userId: string): Promise<{ id: string; title: string }[]> {
  return db
    .selectDistinct({ id: eventType.id, title: eventType.title })
    .from(eventType)
    .innerJoin(eventTypeHost, eq(eventTypeHost.eventTypeId, eventType.id))
    .where(and(eq(eventTypeHost.userId, userId), isNotNull(eventType.teamId)))
    .orderBy(asc(eventType.title), asc(eventType.id));
}

/** The hosts a row names, when the view lists other people's bookings. */
export const hostsOfRow = (b: HostBooking | TeamBooking) => ("hosts" in b ? b.hosts : undefined);
