import { getDb } from "@/db/client";
import { pollConnect } from "@/features/api/server/connect";
import { fail } from "@/lib/api/respond";
import { clientIp, overLocalLimit } from "@/lib/security/public-limits";

export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

async function tokenOf(request: Request): Promise<string | null> {
  const type = request.headers.get("content-type") ?? "";
  const text = (await request.text()).slice(0, 4096);
  if (type.includes("application/json")) {
    try {
      const token = (JSON.parse(text) as { token?: unknown }).token;
      return typeof token === "string" ? token : null;
    } catch {
      return null;
    }
  }
  return new URLSearchParams(text).get("token");
}

/**
 * POST /api/v1/connect/poll (form `token=` or JSON `{token}`), API-013. Until the person answers:
 * 404. Allowed: 200 `{apiKey, username, name, scopes, keyPrefix}`, once; the request is gone
 * after it. Denied: 403. Flat, like Nextcloud's Login Flow v2, so a credential store (Bulwark's
 * plugin proxy) can take `apiKey` out of the answer before the app sees it.
 */
export async function POST(request: Request) {
  if (overLocalLimit("connectPoll", clientIp(request.headers))) return fail(request, "rate_limited", "Too many polls. Poll at most every 2 seconds.");
  const token = await tokenOf(request);
  if (!token) return fail(request, "validation_failed", "token is required.");
  const result = await pollConnect(getDb(), { pollToken: token, now: Date.now() });
  switch (result.state) {
    case "pending":
      return Response.json({ status: "pending" }, { status: 404, headers });
    case "gone":
      return Response.json({ status: "gone" }, { status: 410, headers });
    case "denied":
      return Response.json({ status: "denied" }, { status: 403, headers });
    case "approved":
      return Response.json(
        { status: "approved", apiKey: result.key, keyPrefix: result.keyPrefix, username: result.user.email, name: result.user.name, scopes: result.scopes },
        { status: 200, headers },
      );
  }
}
