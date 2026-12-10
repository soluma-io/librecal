import { getDb } from "@/db/client";
import { reasonInput, cancelApiBooking, BOOKING_ACTION_MESSAGES } from "@/features/api/server/booking-actions";
import { bookingActionJobs } from "@/features/api/server/booking-jobs";
import { getApiBooking } from "@/features/api/server/bookings";
import { apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { BookingFailure } from "@/features/bookings/server/core";
import { issues, readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** POST /api/v1/bookings/{uid}/cancel (bookings:write) `{reason?}`. The host cancels the booking (BKG-010): the time is free again, the invitee is emailed with the reason, calendars and the meeting room are cleaned up. The key acts as the host: an event type that asks the host for a reason refuses an empty one (validation_failed). */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/bookings/[uid]/cancel">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:write", async (caller) => {
    const parsed = reasonInput.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    const db = getDb();
    const found = await getApiBooking(db, caller.user.id, uid, await apiContext(caller));
    if (!found) return fail(request, "not_found", "No such booking of yours.");
    try {
      await cancelApiBooking(db, bookingActionJobs, { bookingId: found.id, hostId: caller.user.id, reason: parsed.data.reason, now: Date.now() });
    } catch (error) {
      if (error instanceof BookingFailure) {
        const code = error.code === "NOT_FOUND" ? "not_found" : error.code === "REASON_REQUIRED" ? "validation_failed" : "conflict";
        return fail(request, code, BOOKING_ACTION_MESSAGES[error.code] ?? "This booking can't be changed that way.");
      }
      throw error;
    }
    const after = await getApiBooking(db, caller.user.id, uid, await apiContext(caller));
    return ok(request, after?.view ?? found.view);
  });
}
