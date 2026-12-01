import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db/client";
import { setDisabledBySubject } from "@/features/admin-users/server/by-subject";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

function authorized(request: Request, secret: string): boolean {
  const given = Buffer.from(/^Bearer\s+(.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "");
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * POST /api/soluma/v1/users/disable | /enable {"sub": "<provider subject>"} (Soluma, AUTH-007): the
 * identity provider's accounts hook turns the account(s) joined to that subject off (sessions end at
 * once) or on again. Bearer SOLUMA_HOOK_SECRET; 404 without it set. Soluma's proxy answers this path
 * only to its own containers. Answers counts only.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/soluma/v1/users/[action]">) {
  const secret = getEnv().SOLUMA_HOOK_SECRET;
  const { action } = await ctx.params;
  if (!secret || (action !== "disable" && action !== "enable")) return json({ error: "Not found" }, 404);
  if (!authorized(request, secret)) return json({ error: "Unauthorized" }, 401);
  let sub: unknown;
  try {
    sub = ((await request.json()) as { sub?: unknown }).sub;
  } catch {
    return json({ error: "Invalid body" }, 400);
  }
  if (typeof sub !== "string" || !/^[A-Za-z0-9_.@:-]{1,255}$/.test(sub)) return json({ error: "Invalid sub" }, 400);
  const result = await setDisabledBySubject(getDb(), sub, action === "disable");
  if (!result.ok) return json({ error: result.reason }, 409);
  logger.info("auth.hook_account_" + action, { found: result.found, changed: result.changed, sessionsEnded: result.sessionsEnded });
  return json({ found: result.found, changed: result.changed, sessionsEnded: result.sessionsEnded });
}
