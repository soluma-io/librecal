import { getOwnerDb } from "@/db/client";
import { errorResponse, json, notFound, organizationIdParam, refusePlatformRequest } from "@/features/platform/server/http";
import { organizationUsage, periodFromQuery } from "@/features/platform/server/organizations";

export const dynamic = "force-dynamic";

/** GET /api/platform/v1/organizations/{id}/usage[?from=&to=]: seats in use and bookings made in the period. */
export async function GET(request: Request, ctx: RouteContext<"/api/platform/v1/organizations/[id]/usage">) {
  const refused = refusePlatformRequest(request);
  if (refused) return refused;
  const id = organizationIdParam((await ctx.params).id);
  if (!id) return notFound();
  const { searchParams } = new URL(request.url);
  const period = periodFromQuery(searchParams.get("from"), searchParams.get("to"), Date.now());
  if (typeof period === "string") return json({ error: period }, 400);
  try {
    return json(await organizationUsage(getOwnerDb(), id, period));
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}
