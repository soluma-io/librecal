import { asc } from "drizzle-orm";
import type { Database } from "@/db/client";
import { team } from "@/db/schema";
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
};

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
      const { tab, eventTypeId, from, to, now } = filter;
      const [bookings, counts, eventTypes] = await Promise.all([
        listTeamBookings(db, actor, chosen.id, { tab, eventTypeId, from, to, now }),
        // As in the person's own view, a filter narrows the list, not the tabs' counts.
        countTeamBookings(db, actor, chosen.id, { now }),
        listTeamEventTypes(db, actor, chosen.id),
      ]);
      return { bookings, counts, teams, eventTypes: eventTypes.map(pick), allHosts: true };
    } catch (error) {
      // The person stopped running the team since the options were read: their own bookings, as below.
      if (!(error instanceof TeamError)) throw error;
    }
  }
  const [bookings, counts, eventTypes] = await Promise.all([
    listHostBookings(db, person.id, filter),
    countHostBookings(db, person.id, { now: filter.now }),
    listEventTypes(db, person.id),
  ]);
  return { bookings, counts, teams, eventTypes: eventTypes.map(pick), allHosts: false };
}

const pick = (et: { id: string; title: string }) => ({ id: et.id, title: et.title });

/** The hosts a row names, when the view lists other people's bookings. */
export const hostsOfRow = (b: HostBooking | TeamBooking) => ("hosts" in b ? b.hosts : undefined);
