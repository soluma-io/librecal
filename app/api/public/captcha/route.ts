import { getDb } from "@/db/client";
import { resolveCaptcha } from "@/features/instance/defaults";
import { getInstanceSettings } from "@/features/instance/server/service";
import { getEnv } from "@/lib/env";
import { newChallenge } from "@/lib/security/captcha";
import { clientIp, overLocalLimit } from "@/lib/security/public-limits";

export const dynamic = "force-dynamic";

/** ALTCHA challenge for the booking form (ADM-007); 404 when the organization has the check off. */
export async function GET(request: Request) {
  const env = getEnv();
  if (resolveCaptcha(await getInstanceSettings(getDb()), env.CAPTCHA) !== "altcha") return Response.json({ error: "Not found" }, { status: 404 });
  if (overLocalLimit("slots", clientIp(request.headers))) return Response.json({ error: "Too many requests" }, { status: 429 });
  return Response.json(await newChallenge(env.AUTH_SECRET), { headers: { "cache-control": "no-store" } });
}
