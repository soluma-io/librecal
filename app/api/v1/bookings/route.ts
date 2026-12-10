import { getDb } from "@/db/client";
import { bookingListQuery, listApiBookings } from "@/features/api/server/bookings";
import { apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { apiCreateInput, createApiBooking, writeResponse } from "@/features/api/server/booking-create";
import { withIdempotency } from "@/lib/api/idempotency";
import { issues, readJson } from "@/lib/api/respond";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/bookings (bookings:read): the bookings the caller hosts, in start order.
 * `from`/`to` (a booking counts while it hasn't ended by `from`), `status` (comma separated),
 * `updatedSince`, `limit` (1-100, default 50), `cursor` from the previous page's meta.
 */
export async function GET(request: Request) {
  return withCaller(request, "bookings:read", async (caller) => {
    const parsed = bookingListQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid query.", { details: issues(parsed.error) });
    const page = await listApiBookings(getDb(), caller.user.id, parsed.data, await apiContext(caller));
    if (!page) return fail(request, "validation_failed", "Invalid cursor.");
    return ok(request, page.bookings, { meta: { nextCursor: page.nextCursor, limit: parsed.data.limit } });
  });
}

/**
 * POST /api/v1/bookings (bookings:create), `Idempotency-Key` required. Books an event type the
 * caller owns, hosts or administers: `{eventTypeId, start, attendee, duration?, guests?, notes?,
 * responses?, locationIndex?, phone?, reservationUid?, anyTime?}`. `anyTime: true` books outside the host's availability (BKG-017). 201 with the booking; a retry with the same
 * key and body returns the first answer with `Idempotent-Replayed: true`. API callers are trusted,
 * so the booker email code does not apply, and a link-only event type needs no link.
 */
export async function POST(request: Request) {
  return withCaller(request, "bookings:create", async (caller) => {
    const body = await readJson(request);
    const parsed = apiCreateInput.safeParse(body);
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    const now = Date.now();
    const deps = { cipher: cipherFromEnv(getEnv()), enqueue, now };
    const db = getDb();
    return withIdempotency(
      db,
      request,
      caller,
      body,
      (idem) => writeResponse(request, () => createApiBooking(db, caller, parsed.data, idem.key ? idem : null, deps)),
      { required: true, now },
    );
  });
}
