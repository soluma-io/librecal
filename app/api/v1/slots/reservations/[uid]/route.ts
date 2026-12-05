import { getDb } from "@/db/client";
import { ok, withCaller } from "@/features/api/server/route-kit";
import { answering, releaseApiSlot } from "@/features/api/server/slots";

export const dynamic = "force-dynamic";

/** DELETE /api/v1/slots/reservations/{uid} (bookings:create): frees a held slot; 200 with `data: null`, 404 when unknown. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/slots/reservations/[uid]">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:create", async (caller) =>
    answering(request, async () => {
      await releaseApiSlot(getDb(), caller, uid);
      return ok(request, null);
    }),
  );
}
