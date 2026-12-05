import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { createApiSchedule, listApiSchedules } from "@/features/api/server/schedules";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/schedules (schedules:read): the caller's schedules, without their rules. */
export async function GET(request: Request) {
  return withCaller(request, "schedules:read", async (caller) => ok(request, await listApiSchedules(getDb(), caller.user.id)));
}

/** POST /api/v1/schedules (schedules:write): the dashboard editor's fields. */
export async function POST(request: Request) {
  return withCaller(request, "schedules:write", async (caller) => {
    const body = await readJson(request, 64 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 64 KB.");
    return respond(request, await createApiSchedule(getDb(), caller.user.id, body), 201);
  });
}
