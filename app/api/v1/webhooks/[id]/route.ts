import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { fail, withCaller } from "@/features/api/server/route-kit";
import { deleteApiWebhook, getApiWebhook, patchApiWebhook, webhookScope } from "@/features/api/server/webhooks";
import { readJson } from "@/lib/api/respond";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const teamOf = (request: Request) => new URL(request.url).searchParams.get("teamId");

/** GET /api/v1/webhooks/{id} (webhooks:read); `?teamId=` for a team's webhook. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/webhooks/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "webhooks:read", async (caller) => {
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, teamOf(request));
    if (!scope.ok) return respond(request, scope);
    return respond(request, await getApiWebhook(db, cipherFromEnv(getEnv()), scope.data, id));
  });
}

/** PATCH /api/v1/webhooks/{id} (webhooks:write): `{ active?, triggers?, headers?, payloadTemplate? }`; a `url` is refused. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/webhooks/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "webhooks:write", async (caller) => {
    const body = await readJson(request);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 16 KB.");
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, teamOf(request));
    if (!scope.ok) return respond(request, scope);
    return respond(request, await patchApiWebhook(db, cipherFromEnv(getEnv()), scope.data, id, body));
  });
}

/** DELETE /api/v1/webhooks/{id} (webhooks:write). */
export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/webhooks/[id]">) {
  const { id } = await ctx.params;
  return withCaller(request, "webhooks:write", async (caller) => {
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, teamOf(request));
    if (!scope.ok) return respond(request, scope);
    return respond(request, await deleteApiWebhook(db, scope.data, id));
  });
}
