import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { withCaller } from "@/features/api/server/route-kit";
import { redeliverApi, webhookScope } from "@/features/api/server/webhooks";
import { enqueue } from "@/lib/jobs/enqueue";

export const dynamic = "force-dynamic";

/** POST /api/v1/webhooks/{id}/deliveries/{deliveryId}/redeliver (webhooks:write): 202 once a failed delivery is queued again. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/webhooks/[id]/deliveries/[deliveryId]/redeliver">) {
  const { id, deliveryId } = await ctx.params;
  return withCaller(request, "webhooks:write", async (caller) => {
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, new URL(request.url).searchParams.get("teamId"));
    if (!scope.ok) return respond(request, scope);
    const queue = async (queued: string) => void (await enqueue("webhookDeliver", { deliveryId: queued }));
    return respond(request, await redeliverApi(db, scope.data, id, deliveryId, { enqueue: queue }), 202);
  });
}
