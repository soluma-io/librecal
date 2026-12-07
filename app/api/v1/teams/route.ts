import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { createApiTeam, listApiTeams } from "@/features/api/server/teams";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/teams (teams:members:read): the teams the person manages (every team for an admin). */
export async function GET(request: Request) {
  return withCaller(request, "teams:members:read", async (caller) => ok(request, await listApiTeams(getDb(), actorOf(caller))));
}

/**
 * POST /api/v1/teams: the dashboard form's fields. Admins only, and an app never acts with admin
 * rights, so through an app this answers 403. No scope grants it.
 */
export async function POST(request: Request) {
  return withCaller(request, null, async (caller) => {
    const body = await readJson(request);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body.");
    return respond(request, await createApiTeam(getDb(), actorOf(caller), body), 201);
  });
}
