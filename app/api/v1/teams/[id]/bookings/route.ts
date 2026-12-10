import { getDb } from "@/db/client";
import { apiContext, withCaller } from "@/features/api/server/route-kit";
import { handleTeamBookings } from "@/features/bookings/server/team-list";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/teams/{id}/bookings (teams:read): every booking of the team's event types, for the
 * team's managers. Takes the bookings list's query plus `member` (a user id), cursor-paged.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/bookings">) {
  const { id } = await ctx.params;
  return withCaller(request, "teams:read", async (caller) => handleTeamBookings(request, getDb(), caller, id, await apiContext(caller)));
}
