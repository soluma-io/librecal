import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { fail, withCaller } from "@/features/api/server/route-kit";
import { createApiTeamEventType, listApiTeamEventTypes } from "@/features/api/server/team-event-types";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/teams/{id}/event-types (teams:members:read): any member; a private team shows a member only their own host row. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/event-types">) {
  const { id } = await ctx.params;
  return withCaller(request, "teams:members:read", async (caller) => respond(request, await listApiTeamEventTypes(getDb(), caller.user.id, id)));
}

/** POST /api/v1/teams/{id}/event-types (event_types:write, team admins): the editor's fields plus `schedulingType`. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/event-types">) {
  const { id } = await ctx.params;
  return withCaller(request, "event_types:write", async (caller) => {
    const body = await readJson(request, 64 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 64 KB.");
    return respond(request, await createApiTeamEventType(getDb(), caller.user.id, id, body), 201);
  });
}
