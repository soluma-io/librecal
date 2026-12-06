import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { getApiBookingLimits, putApiBookingLimits } from "@/features/api/server/schedules";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/me/booking-limits (schedules:read): the caller's own limits across all their event types. */
export async function GET(request: Request) {
  return withCaller(request, "schedules:read", async (caller) => ok(request, await getApiBookingLimits(getDb(), caller.user.id)));
}

/** PUT /api/v1/me/booking-limits (schedules:write): replaces both limit sets. */
export async function PUT(request: Request) {
  return withCaller(request, "schedules:write", async (caller) => {
    const body = await readJson(request, 4 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 4 KB.");
    return respond(request, await putApiBookingLimits(getDb(), caller.user.id, body));
  });
}
