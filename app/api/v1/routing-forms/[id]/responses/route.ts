import { getDb } from "@/db/client";
import { responsesQuery } from "@/features/api/openapi/routing-forms";
import { listApiResponses } from "@/features/api/server/routing-forms";
import { actorOf, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { respond } from "@/features/api/server/event-types";
import { issues } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/routing-forms/{id}/responses (routing_forms:read): newest first, with answers, trace,
 * action, matched rule, routed hosts and the booking uid when one carries the response.
 * `from` (inclusive) and `to` (exclusive) are ISO times, `limit` 1-100 (default 50), `cursor` from the previous page's meta.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/routing-forms/[id]/responses">) {
  const { id } = await ctx.params;
  return withCaller(request, "routing_forms:read", async (caller) => {
    const parsed = responsesQuery.strict().safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid query.", { details: issues(parsed.error) });
    const { from, to, limit, cursor } = parsed.data;
    const page = await listApiResponses(getDb(), actorOf(caller), id, {
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      limit,
      cursor,
    });
    if (!page.ok) return respond(request, page);
    return ok(request, page.data.responses, { meta: { nextCursor: page.data.nextCursor, limit } });
  });
}
