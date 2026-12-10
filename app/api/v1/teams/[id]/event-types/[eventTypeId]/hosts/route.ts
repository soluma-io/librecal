import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, apiContext, fail, withCaller } from "@/features/api/server/route-kit";
import { putApiHosts } from "@/features/api/server/team-event-types";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** PUT /api/v1/teams/{id}/event-types/{eventTypeId}/hosts (event_types:write, the team's managers; hosts must be in the team): replaces the host list and the distribution options. */
export async function PUT(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/event-types/[eventTypeId]/hosts">) {
  const { id, eventTypeId } = await ctx.params;
  return withCaller(request, "event_types:write", async (caller) => {
    const body = await readJson(request, 64 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 64 KB.");
    return respond(request, await putApiHosts(getDb(), actorOf(caller), id, eventTypeId, body, (await apiContext(caller)).now));
  });
}
