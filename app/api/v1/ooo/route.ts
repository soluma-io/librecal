import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { createApiOoo, listApiOoo } from "@/features/api/server/ooo";
import { fail, withCaller } from "@/features/api/server/route-kit";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/ooo (schedules:read): entries that have not ended; `subjectId` needs team admin rights, `from` and `to` are dates. */
export async function GET(request: Request) {
  return withCaller(request, "schedules:read", async (caller) => {
    const params = new URL(request.url).searchParams;
    const query = { subjectId: params.get("subjectId") ?? undefined, from: params.get("from") ?? undefined, to: params.get("to") ?? undefined };
    return respond(request, await listApiOoo(getDb(), caller.user.id, query));
  });
}

/** POST /api/v1/ooo (schedules:write): an entry for the caller, or for `subjectId` when the caller administers their team. */
export async function POST(request: Request) {
  return withCaller(request, "schedules:write", async (caller) => {
    const body = await readJson(request, 16 * 1024);
    if (typeof body !== "object" || body === null || Array.isArray(body)) return fail(request, "validation_failed", "Send a JSON object of at most 16 KB.");
    const { subjectId, ...entry } = body as Record<string, unknown>;
    if (subjectId !== undefined && (typeof subjectId !== "string" || !subjectId || subjectId.length > 64)) {
      return fail(request, "validation_failed", "Invalid body.", { details: [{ path: "subjectId", issue: "Expected a user id" }] });
    }
    return respond(request, await createApiOoo(getDb(), caller.user.id, subjectId, entry), 201);
  });
}
