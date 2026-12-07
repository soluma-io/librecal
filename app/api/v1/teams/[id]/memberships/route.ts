import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, withCaller } from "@/features/api/server/route-kit";
import { listApiMembers } from "@/features/api/server/teams";

export const dynamic = "force-dynamic";

/** GET /api/v1/teams/{id}/memberships (teams:members:read): members see only themselves in a private team. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/memberships">) {
  const { id } = await ctx.params;
  return withCaller(request, "teams:members:read", async (caller) =>
    respond(request, await listApiMembers(getDb(), actorOf(caller), id)),
  );
}
