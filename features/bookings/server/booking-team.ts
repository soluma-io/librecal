import { type SQL, sql } from "drizzle-orm";
import { eventType, team } from "@/db/schema";

/**
 * The join condition from a booking's event type to its team: the event type's own team, or for a
 * managed copy (a member's own event type) the team of the template it was copied from. A copy that
 * was detached from its template has no parent and so no team.
 */
export function bookingTeamOn(): SQL {
  return sql`${team.id} = coalesce(${eventType.teamId}, (select p.team_id from event_type p where p.id = ${eventType.parentId}))`;
}
