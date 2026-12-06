import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { withCaller } from "@/features/api/server/route-kit";
import { pingApi, webhookScope } from "@/features/api/server/webhooks";
import { enqueue } from "@/lib/jobs/enqueue";

export const dynamic = "force-dynamic";

/** POST /api/v1/webhooks/{id}/ping (webhooks:write): 202 once a PING delivery is queued, even for a paused webhook. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/webhooks/[id]/ping">) {
  const { id } = await ctx.params;
  return withCaller(request, "webhooks:write", async (caller) => {
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, new URL(request.url).searchParams.get("teamId"));
    if (!scope.ok) return respond(request, scope);
    const queue = async (queued: string) => void (await enqueue("webhookDeliver", { deliveryId: queued }));
    return respond(request, await pingApi(db, caller.user.id, scope.data, id, { enqueue: queue }), 202);
  });
}
