import { z } from "zod";
import { getDb } from "@/db/client";
import { makeOneTimeLink } from "@/features/api/server/event-types";
import { apiContext, fail, ok, withCaller } from "@/features/api/server/route-kit";
import { issues, readJson } from "@/lib/api/respond";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const body = z.object({ expiresInDays: z.number().int().min(1).max(365).optional() }).strict();

/** POST /api/v1/event-types/{id}/one-time-links {expiresInDays?} (links:write): a single-use booking link (EVT-015). */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/event-types/[id]/one-time-links">) {
  const { id } = await ctx.params;
  return withCaller(request, "links:write", async (caller) => {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return fail(request, "validation_failed", "Invalid body.", { details: issues(parsed.error) });
    const days = parsed.data.expiresInDays;
    const expiresAt = days ? new Date(Date.now() + days * 86_400_000) : null;
    const link = await makeOneTimeLink(getDb(), cipherFromEnv(getEnv()), caller.user.id, id, apiContext(caller), expiresAt);
    if (!link) return fail(request, "not_found", "No such event type of yours (team event types have no one-time links).");
    return ok(request, link, { status: 201 });
  });
}
