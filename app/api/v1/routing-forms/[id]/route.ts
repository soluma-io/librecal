import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { getApiForm } from "@/features/api/server/routing-forms";
import { actorOf, withCaller } from "@/features/api/server/route-kit";

export const dynamic = "force-dynamic";

/** GET /api/v1/routing-forms/{id} (routing_forms:read): fields, rules with their host filters, and the fallback. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/routing-forms/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "routing_forms:read", async (caller) =>
    respond(request, await getApiForm(getDb(), actorOf(caller), id)),
  );
}
