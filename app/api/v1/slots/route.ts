import { getDb } from "@/db/client";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { answering, listApiSlots, slotsQuery } from "@/features/api/server/slots";
import { issues } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/slots (slots:read): `eventTypeId`, `start`, `end` (ISO, at most 45 days apart),
 * `duration?`, `timeZone?` (days for `explain`), `explain?=true`. The open times of an event type
 * the caller may book. With `explain`, the owner (or a team admin) also gets why each other time
 * isn't offered; anyone else gets 403.
 */
export async function GET(request: Request) {
  return withCaller(request, "slots:read", async (caller) => {
    const parsed = slotsQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid query.", { details: issues(parsed.error) });
    return answering(request, async () => ok(request, await listApiSlots(getDb(), caller, parsed.data, Date.now())));
  });
}
