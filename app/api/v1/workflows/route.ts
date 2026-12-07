import { getDb } from "@/db/client";
import { workflowsQuery } from "@/features/api/openapi/routing-forms";
import { respond } from "@/features/api/server/event-types";
import { actorOf, fail, withCaller } from "@/features/api/server/route-kit";
import { listApiWorkflows } from "@/features/api/server/workflows";
import { issues } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/workflows (workflows:read): the workflows of exactly one of `eventTypeId`, `teamId` (admin) or `routingFormId`, each with its steps. */
export async function GET(request: Request) {
  return withCaller(request, "workflows:read", async (caller) => {
    const parsed = workflowsQuery.strict().safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid query.", { details: issues(parsed.error) });
    return respond(request, await listApiWorkflows(getDb(), actorOf(caller), parsed.data));
  });
}
