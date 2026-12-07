import { getDb } from "@/db/client";
import { ApiWriteError } from "@/features/api/server/booking-create";
import { addApiGuests, apiGuestsInput } from "@/features/api/server/booking-edits";
import { bookingActionJobs } from "@/features/api/server/booking-jobs";
import { actorOf, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { issues, readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/bookings/{uid}/guests (bookings:create) `{emails}` (1 to 10). Adds guests to a
 * booking, keeping its time and uid: the organizer, a host or a team admin may. New guests get the
 * confirmation, everyone else an updated invitation. Addresses already on the booking are skipped;
 * the total must stay within the event type's guest limit (409 otherwise).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/bookings/[uid]/guests">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:create", async (caller) => {
    const parsed = apiGuestsInput.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    try {
      const view = await addApiGuests(getDb(), bookingActionJobs, {
        actorId: actorOf(caller),
        uid,
        emails: parsed.data.emails,
        now: Date.now(),
      });
      return ok(request, view);
    } catch (error) {
      if (error instanceof ApiWriteError) return fail(request, error.code, error.message, { details: error.details });
      throw error;
    }
  });
}
