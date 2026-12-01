import { getDb } from "@/db/client";
import { listApiEventTypes } from "@/features/api/server/event-types";
import { apiContext, ok, withCaller } from "@/features/api/server/route-kit";

export const dynamic = "force-dynamic";

/** GET /api/v1/event-types (event_types:read): own event types, then team ones the person hosts. */
export async function GET(request: Request) {
  return withCaller(request, "event_types:read", async (caller) => ok(request, await listApiEventTypes(getDb(), caller.user.id, apiContext(caller))));
}
