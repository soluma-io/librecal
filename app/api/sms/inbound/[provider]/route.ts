import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db/client";
import { clearOptOut, inboundKeyword, recordOptOut } from "@/features/workflows/server/sms-opt-out";
import { getEnv } from "@/lib/env";
import { toE164 } from "@/lib/integrations/sms/e164";
import { validTwilioSignature } from "@/lib/integrations/sms/twilio";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
const forbidden = () => json({ error: "Forbidden" }, 403);

function bearerMatches(request: Request, secret: string): boolean {
  const given = Buffer.from(/^Bearer\s+(.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "");
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function applyReply(from: unknown, body: unknown): Promise<void> {
  if (typeof from !== "string" || typeof body !== "string") return;
  const phone = toE164(from);
  const keyword = inboundKeyword(body);
  if (!phone || !keyword) return;
  if (keyword === "stop") await recordOptOut(getDb(), phone, "inbound");
  else await clearOptOut(getDb(), phone);
  // The message itself is never logged or echoed; the number is not logged either.
  logger.info("sms.inbound_keyword", { keyword });
}

/**
 * POST /api/sms/inbound/twilio | http (NTF-009): the provider's reply webhook. STOP-type replies
 * opt the number out of workflow SMS; START-type replies opt it back in. Only the provider that
 * SMS_PROVIDER names answers; others get 404. The message is never echoed.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/sms/inbound/[provider]">) {
  const { provider } = await ctx.params;
  const env = getEnv();
  if ((provider !== "twilio" && provider !== "http") || provider !== env.SMS_PROVIDER) return json({ error: "Not found" }, 404);

  if (provider === "http") {
    if (!env.SMS_INBOUND_SECRET || !bearerMatches(request, env.SMS_INBOUND_SECRET)) return forbidden();
    let payload: { from?: unknown; body?: unknown };
    try {
      payload = (await request.json()) as typeof payload;
    } catch {
      return json({ error: "Invalid body" }, 400);
    }
    await applyReply(payload?.from, payload?.body);
    return json({ ok: true });
  }

  if (!env.TWILIO_AUTH_TOKEN) return forbidden();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return forbidden();
  }
  const params: [string, string][] = [];
  for (const [key, value] of form.entries()) if (typeof value === "string") params.push([key, value]);
  // Behind a proxy request.url is the internal origin; Twilio signed the public one.
  const url = `${env.APP_URL}/api/sms/inbound/twilio${new URL(request.url).search}`;
  if (!validTwilioSignature(env.TWILIO_AUTH_TOKEN, url, params, request.headers.get("x-twilio-signature"))) return forbidden();
  await applyReply(form.get("From"), form.get("Body"));
  return new Response("<Response/>", { status: 200, headers: { ...NO_STORE, "content-type": "text/xml; charset=utf-8" } });
}
