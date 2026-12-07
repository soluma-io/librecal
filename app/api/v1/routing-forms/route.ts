import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { listApiForms } from "@/features/api/server/routing-forms";
import { actorOf, withCaller } from "@/features/api/server/route-kit";

export const dynamic = "force-dynamic";

/** GET /api/v1/routing-forms (routing_forms:read): the forms you manage, your own and those of teams you administer. */
export async function GET(request: Request) {
  return withCaller(request, "routing_forms:read", async (caller) =>
    respond(request, await listApiForms(getDb(), actorOf(caller))),
  );
}
