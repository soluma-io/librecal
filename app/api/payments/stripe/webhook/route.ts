import { getDb } from "@/db/client";
import { loadPaymentConfig } from "@/features/payments/server/config";
import { enqueueInTx } from "@/features/payments/server/runtime";
import { handlePaymentWebhook } from "@/features/payments/server/webhook";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Bodies Stripe sends are a few kilobytes; anything far larger is not Stripe. */
const MAX_BODY = 512 * 1024;

/**
 * POST /api/payments/stripe/webhook (PAY-003): Stripe's signed notifications. The signature is
 * checked over the raw body with the webhook signing secret before anything is read.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Too large" }, { status: 413 });
  const env = getEnv();
  const db = getDb();
  const cipher = cipherFromEnv(env);
  const config = await loadPaymentConfig(db, env, cipher);
  const result = await handlePaymentWebhook({ db, cipher, config, enqueue: enqueueInTx, now: Date.now }, raw, request.headers);
  return Response.json(result.body, { status: result.status, headers: { "cache-control": "no-store" } });
}
