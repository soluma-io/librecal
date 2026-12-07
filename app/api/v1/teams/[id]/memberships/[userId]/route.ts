import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, fail, withCaller } from "@/features/api/server/route-kit";
import { deleteApiMember, patchApiMember, removeQuery } from "@/features/api/server/teams";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/teams/{id}/memberships/{userId} (teams:write): `{ role }`; owner changes are for owners. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/memberships/[userId]">) {
  const { id, userId } = await ctx.params;
  return withCaller(request, "teams:write", async (caller) => {
    const body = await readJson(request);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body.");
    return respond(request, await patchApiMember(getDb(), actorOf(caller), id, userId, body));
  });
}

/**
 * DELETE /api/v1/teams/{id}/memberships/{userId} (teams:write): removes the member, or leaves the team
 * when it is the caller. `?futureBookings=reassign|cancel` (default reassign) decides their future team bookings.
 */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/memberships/[userId]">) {
  const { id, userId } = await ctx.params;
  return withCaller(request, "teams:write", async (caller) => {
    const query = removeQuery.safeParse({ futureBookings: new URL(request.url).searchParams.get("futureBookings") ?? undefined });
    if (!query.success) return fail(request, "validation_failed", "futureBookings must be reassign or cancel.", { details: [{ path: "futureBookings", issue: "Use reassign or cancel" }] });
    return respond(
      request,
      await deleteApiMember(getDb(), actorOf(caller), id, userId, query.data.futureBookings, Date.now()),
    );
  });
}
