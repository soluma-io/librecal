import { getDb } from "@/db/client";
import { apiRescheduleInput, rescheduleApiBooking, writeResponse } from "@/features/api/server/booking-create";
import { fail, withCaller } from "@/features/api/server/route-kit";
import { withIdempotency } from "@/lib/api/idempotency";
import { issues, readJson } from "@/lib/api/respond";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/bookings/{uid}/reschedule (bookings:create) `{start, reason?}`. A host moves a
 * booking they organize or co-host: the attendee, answers and location stay, the old booking is
 * cancelled as rescheduled by the host, and the attendee is emailed. `Idempotency-Key` is optional.
 * 201 with the new booking; 409 when the booking can't be moved or the time is taken.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/bookings/[uid]/reschedule">) {
  const { uid } = await ctx.params;
  return withCaller(request, "bookings:create", async (caller) => {
    const body = await readJson(request);
    const parsed = apiRescheduleInput.safeParse(body);
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    const now = Date.now();
    const deps = { cipher: cipherFromEnv(getEnv()), enqueue, now };
    const db = getDb();
    return withIdempotency(
      db,
      request,
      caller,
      body,
      (idem) => writeResponse(request, () => rescheduleApiBooking(db, caller, uid, parsed.data, idem.key ? idem : null, deps)),
      { required: false, now },
    );
  });
}
