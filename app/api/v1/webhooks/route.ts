import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { fail, withCaller } from "@/features/api/server/route-kit";
import { createApiWebhook, listApiWebhooks, webhookScope } from "@/features/api/server/webhooks";
import { readJson } from "@/lib/api/respond";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** GET /api/v1/webhooks (webhooks:read): your webhooks, or a team's with `?teamId=` (team admin). Header values are never listed. */
export async function GET(request: Request) {
  return withCaller(request, "webhooks:read", async (caller) => {
    const db = getDb();
    const scope = await webhookScope(db, caller.user.id, new URL(request.url).searchParams.get("teamId"));
    if (!scope.ok) return respond(request, scope);
    return respond(request, await listApiWebhooks(db, cipherFromEnv(getEnv()), scope.data));
  });
}

/** POST /api/v1/webhooks (webhooks:write): 201 with the webhook and its signing secret, shown once. `teamId` in the body makes it a team webhook. */
export async function POST(request: Request) {
  return withCaller(request, "webhooks:write", async (caller) => {
    const body = await readJson(request);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body of at most 16 KB.");
    const env = getEnv();
    const db = getDb();
    return respond(request, await createApiWebhook(db, cipherFromEnv(env), caller.user.id, body, { allowPrivate: env.WEBHOOK_ALLOW_PRIVATE }), 201);
  });
}
