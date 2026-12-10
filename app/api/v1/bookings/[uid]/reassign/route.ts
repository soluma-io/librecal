import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { booking } from "@/db/schema";
import { REASSIGN_MESSAGES, reassignApiBooking, reassignInput } from "@/features/api/server/booking-actions";
import { bookingActionJobs } from "@/features/api/server/booking-jobs";
import { getApiBooking } from "@/features/api/server/bookings";
import { actorOf, apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { ReassignError } from "@/features/bookings/server/reassign";
import { issues, readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/bookings/{uid}/reassign (bookings:write) `{toUserId?, reason?}`. Moves a future
 * round-robin booking to another pool host (TEAM-011): the named one, or the next free host. The
 * organizer or a team admin may. The booking is found by uid, not by host, so an admin can reach a
 * teammate's booking; `reassignBooking` decides who may.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/bookings/[uid]/reassign">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:write", async (caller) => {
    const parsed = reassignInput.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    const db = getDb();
    const [found] = uid && uid.length <= 64 ? await db.select({ id: booking.id }).from(booking).where(eq(booking.uid, uid)) : [];
    if (!found) return fail(request, "not_found", REASSIGN_MESSAGES.NOT_FOUND);
    let toUserId: string;
    try {
      ({ toUserId } = await reassignApiBooking(db, bookingActionJobs, {
        actorId: actorOf(caller),
        bookingId: found.id,
        toUserId: parsed.data.toUserId,
        reason: parsed.data.reason,
        now: Date.now(),
      }));
    } catch (error) {
      if (error instanceof ReassignError) return fail(request, error.code === "NOT_FOUND" ? "not_found" : error.code === "FORBIDDEN" ? "forbidden" : "conflict", REASSIGN_MESSAGES[error.code]);
      throw error;
    }
    // The new host is a host of the booking now; the actor may be an admin who is not.
    const after = await getApiBooking(db, toUserId, uid, await apiContext(caller));
    return ok(request, after?.view ?? null);
  });
}
