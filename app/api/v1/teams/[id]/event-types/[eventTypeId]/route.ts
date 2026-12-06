import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { apiContext, fail, withCaller } from "@/features/api/server/route-kit";
import { deleteApiTeamEventType, getApiTeamEventType, patchApiTeamEventType } from "@/features/api/server/team-event-types";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/v1/teams/[id]/event-types/[eventTypeId]">;

/** GET /api/v1/teams/{id}/event-types/{eventTypeId} (teams:members:read): any member. */
export async function GET(request: Request, ctx: Ctx) {
  const { id, eventTypeId } = await ctx.params;
  return withCaller(request, "teams:members:read", async (caller) => respond(request, await getApiTeamEventType(getDb(), caller.user.id, id, eventTypeId)));
}

/** PATCH /api/v1/teams/{id}/event-types/{eventTypeId} (event_types:write, team admins): only the fields sent change. */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id, eventTypeId } = await ctx.params;
  return withCaller(request, "event_types:write", async (caller) => {
    const body = await readJson(request, 64 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 64 KB.");
    return respond(request, await patchApiTeamEventType(getDb(), caller.user.id, id, eventTypeId, body));
  });
}

/** DELETE /api/v1/teams/{id}/event-types/{eventTypeId} (event_types:write, team admins): refused while it has upcoming bookings. */
export async function DELETE(request: Request, ctx: Ctx) {
  const { id, eventTypeId } = await ctx.params;
  return withCaller(request, "event_types:write", async (caller) => respond(request, await deleteApiTeamEventType(getDb(), caller.user.id, id, eventTypeId, apiContext(caller).now)));
}
