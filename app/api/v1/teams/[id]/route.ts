import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, fail, withCaller } from "@/features/api/server/route-kit";
import { deleteApiTeam, getApiTeam, patchApiTeam } from "@/features/api/server/teams";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/teams/{id} (teams:members:read): the team's managers (and admins). */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/teams/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "teams:members:read", async (caller) =>
    respond(request, await getApiTeam(getDb(), actorOf(caller), id)),
  );
}

/**
 * PATCH /api/v1/teams/{id} (schedules:write): only the keys sent change. The team's managers may
 * send the limits alone; any other key is the team's identity, which needs an admin.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/teams/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "schedules:write", async (caller) => {
    const body = await readJson(request);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body.");
    return respond(request, await patchApiTeam(getDb(), actorOf(caller), id, body));
  });
}

/** DELETE /api/v1/teams/{id}: admins only (403 through an app); refused while team event types have upcoming bookings. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/teams/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, null, async (caller) =>
    respond(request, await deleteApiTeam(getDb(), actorOf(caller), id, Date.now())),
  );
}
