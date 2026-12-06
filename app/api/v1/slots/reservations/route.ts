import { getDb } from "@/db/client";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { answering, reserveApiSlot, reserveInput } from "@/features/api/server/slots";
import { issues, readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/slots/reservations (bookings:create) `{eventTypeId, start, duration?}`. Holds a
 * slot of a personal event type for five minutes; book it with `reservationUid` on
 * POST /api/v1/bookings. 201 with `{reservationUid, expiresAt}`; team event types give 400.
 */
export async function POST(request: Request) {
  return withCaller(request, "bookings:create", async (caller) => {
    const parsed = reserveInput.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    return answering(request, async () => ok(request, await reserveApiSlot(getDb(), caller, parsed.data, Date.now()), { status: 201 }));
  });
}
