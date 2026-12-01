import { getDb } from "@/db/client";
import { bookingListQuery, listApiBookings } from "@/features/api/server/bookings";
import { apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { issues } from "@/lib/api/respond";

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
    const page = await listApiBookings(getDb(), caller.user.id, parsed.data, apiContext(caller));
    if (!page) return fail(request, "validation_failed", "Invalid cursor.");
    return ok(request, page.bookings, { meta: { nextCursor: page.nextCursor, limit: parsed.data.limit } });
  });
}
