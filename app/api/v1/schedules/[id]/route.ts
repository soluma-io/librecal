import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { fail, ok, withCaller } from "@/features/api/server/route-kit";
import { deleteApiSchedule, getApiSchedule, patchApiSchedule } from "@/features/api/server/schedules";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** GET /api/v1/schedules/{id} (schedules:read): one schedule with its rules and date overrides. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/schedules/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "schedules:read", async (caller) => {
    const view = await getApiSchedule(getDb(), caller.user.id, id);
    return view ? ok(request, view) : fail(request, "not_found", "No such schedule of yours.");
  });
}

/** PATCH /api/v1/schedules/{id} (schedules:write): only the keys sent change; `isDefault: true` makes it the default. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/schedules/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "schedules:write", async (caller) => {
    const body = await readJson(request, 64 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 64 KB.");
    return respond(request, await patchApiSchedule(getDb(), caller.user.id, id, body));
  });
}

/** DELETE /api/v1/schedules/{id} (schedules:write): not the default; event types using it fall back to the default. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/schedules/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "schedules:write", async (caller) => respond(request, await deleteApiSchedule(getDb(), caller.user.id, id)));
}
