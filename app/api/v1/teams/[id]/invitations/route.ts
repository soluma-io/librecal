import { getDb } from "@/db/client";
import { respond } from "@/features/api/server/event-types";
import { actorOf, fail, withCaller } from "@/features/api/server/route-kit";
import { createApiInvitation, listApiInvitations } from "@/features/api/server/teams";
import { readJson } from "@/lib/api/respond";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** GET /api/v1/teams/{id}/invitations (teams:members:read): pending invitations, for admins (403 through an app). */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/invitations">) {
  const { id } = await ctx.params;
  return withCaller(request, "teams:members:read", async (caller) =>
    respond(request, await listApiInvitations(getDb(), actorOf(caller), id)),
  );
}

/** POST /api/v1/teams/{id}/invitations: `{ email }`; sends the invitation email. Admins only, so 403 through an app. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/teams/[id]/invitations">) {
  const { id } = await ctx.params;
  return withCaller(request, null, async (caller) => {
    const body = await readJson(request);
    if (body === undefined) return fail(request, "validation_failed", "Send a JSON body.");
    const env = getEnv();
    return respond(
      request,
      await createApiInvitation(getDb(), { cipher: cipherFromEnv(env), env }, actorOf(caller), id, body, Date.now()),
      201,
    );
  });
}
