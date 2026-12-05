import { getDb } from "@/db/client";
import { deliveriesQuery } from "@/features/api/openapi/webhooks";
import { respond } from "@/features/api/server/event-types";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { listApiDeliveries, webhookScope } from "@/features/api/server/webhooks";
import { issues } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/webhooks/{id}/deliveries (webhooks:read): newest first; `limit` (1-100, default 50), `cursor` from the previous page's meta, `teamId` for a team's webhook. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/webhooks/[id]/deliveries">) {
  const { id } = await ctx.params;
  return withCaller(request, "webhooks:read", async (caller) => {
    const parsed = deliveriesQuery.strict().safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid query.", { details: issues(parsed.error) });
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, parsed.data.teamId);
    if (!scope.ok) return respond(request, scope);
    const page = await listApiDeliveries(db, scope.data, id, { limit: parsed.data.limit, cursor: parsed.data.cursor });
    if (!page.ok) return respond(request, page);
    return ok(request, page.data.deliveries, { meta: { nextCursor: page.data.nextCursor, limit: parsed.data.limit } });
  });
}
