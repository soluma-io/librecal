import { getDb } from "@/db/client";
import { getApiBooking } from "@/features/api/server/bookings";
import { apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";

export const dynamic = "force-dynamic";

/** GET /api/v1/bookings/{uid} (bookings:read): one booking the caller hosts. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/bookings/[uid]">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:read", async (caller) => {
    const found = await getApiBooking(getDb(), caller.user.id, uid, await apiContext(caller));
    return found ? ok(request, found.view) : fail(request, "not_found", "No such booking of yours.");
  });
}
