import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { deleteApiOoo, patchApiOoo } from "@/features/api/server/ooo";
import { fail, withCaller } from "@/features/api/server/route-kit";
import { readJson } from "@/lib/api/respond";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/ooo/{id} (schedules:write): only the keys sent change. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/ooo/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "schedules:write", async (caller) => {
    const body = await readJson(request, 16 * 1024);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 16 KB.");
    return respond(request, await patchApiOoo(getDb(), caller.user.id, id, body));
  });
}

/** DELETE /api/v1/ooo/{id} (schedules:write). */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/ooo/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "schedules:write", async (caller) => respond(request, await deleteApiOoo(getDb(), caller.user.id, id)));
}
