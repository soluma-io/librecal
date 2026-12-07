import { getDb } from "@/db/client";
import { ApiWriteError } from "@/features/api/server/booking-create";
import { apiLocationInput, changeApiLocation } from "@/features/api/server/booking-edits";
import { bookingActionJobs } from "@/features/api/server/booking-jobs";
import { actorOf, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { issues, readJson } from "@/lib/api/respond";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/v1/bookings/{uid}/location (bookings:create) `{index, phone?}` or `{kind, value}`.
 * Changes where a booking happens, keeping its time and uid: the organizer, a host or a team admin
 * may. The invitees get an updated invitation and `LOCATION_UPDATED` webhooks fire. 409 when the
 * booking is over, cancelled or seated.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/bookings/[uid]/location">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:create", async (caller) => {
    const parsed = apiLocationInput.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    try {
      const view = await changeApiLocation(getDb(), bookingActionJobs, {
        actorId: actorOf(caller),
        uid,
        location: parsed.data,
        now: Date.now(),
        jitsiBaseUrl: getEnv().JITSI_BASE_URL,
      });
      return ok(request, view);
    } catch (error) {
      if (error instanceof ApiWriteError) return fail(request, error.code, error.message, { details: error.details });
      throw error;
    }
  });
}
