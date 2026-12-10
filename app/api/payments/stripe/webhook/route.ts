import { DEFAULT_ORGANIZATION_ID } from "@/db/schema/organization";
import { receiveStripeWebhook } from "@/features/payments/server/webhook-endpoint";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

let warned = false;

/**
 * POST /api/payments/stripe/webhook (PAY-003): the endpoint before each organization had its own
 * (0.30). It serves the `default` organization only, so a Stripe endpoint added with this URL
 * keeps working. A later release removes it and says so in its upgrade notes (ADR-0023): the
 * endpoint's URL in Stripe becomes `/api/payments/stripe/webhook/default` (Settings > Payments shows it).
 */
export async function POST(request: Request) {
  if (!warned) {
    warned = true;
    logger.info("payment.webhook_deprecated_path", { use: `/api/payments/stripe/webhook/${DEFAULT_ORGANIZATION_ID}` });
  }
  return receiveStripeWebhook(request, DEFAULT_ORGANIZATION_ID);
}
