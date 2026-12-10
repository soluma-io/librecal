import { getDb } from "@/db/client";
import { createApiEventType, listApiEventTypes, respond } from "@/features/api/server/event-types";
import { apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/event-types (event_types:read): own event types, then team ones the person hosts. */
export async function GET(request: Request) {
  return withCaller(request, "event_types:read", async (caller) => ok(request, await listApiEventTypes(getDb(), caller.user.id, await apiContext(caller))));
}

/** POST /api/v1/event-types (event_types:write): the dashboard editor's fields, questions and locations included. */
export async function POST(request: Request) {
  return withCaller(request, "event_types:write", async (caller) => {
    const body = await readJson(request, 64 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 64 KB.");
    return respond(request, await createApiEventType(getDb(), caller.user.id, body, await apiContext(caller)), 201);
  });
}
