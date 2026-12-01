import { getDb } from "@/db/client";
import { startConnect } from "@/features/api/server/connect";
import { fail, ok, readJson } from "@/lib/api/respond";
import { getEnv } from "@/lib/env";
import { clientIp, overLocalLimit } from "@/lib/security/public-limits";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/connect {name?, scopes?} (API-013): an app asks to be connected to someone's
 * account. Answers the link the person opens (`login`) and what the app polls with (`poll`).
 * No authentication: nothing is granted until a signed-in person allows it on that page.
 */
export async function POST(request: Request) {
  if (overLocalLimit("connect", clientIp(request.headers))) return fail(request, "rate_limited", "Too many connection requests. Try again in a minute.");
  const body = await readJson(request);
  if (body === undefined || typeof body !== "object" || body === null || Array.isArray(body)) return fail(request, "validation_failed", "The body must be a JSON object.");
  const { name, scopes } = body as { name?: unknown; scopes?: unknown };
  const appUrl = getEnv().APP_URL;
  const flow = await startConnect(getDb(), { appName: name, scopes, now: Date.now() });
  return ok(
    request,
    {
      login: `${appUrl}/settings/connect/${flow.loginToken}`,
      poll: { endpoint: `${appUrl}/api/v1/connect/poll`, token: flow.pollToken },
      expiresAt: flow.expiresAt.toISOString(),
      scopes: flow.scopes,
    },
    { status: 201 },
  );
}
