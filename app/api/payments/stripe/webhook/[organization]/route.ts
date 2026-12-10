import { receiveStripeWebhook } from "@/features/payments/server/webhook-endpoint";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/stripe/webhook/{organization} (PAY-003, ADR-0023): Stripe's signed
 * notifications for the organization the path names. It answers on any host (proxy.ts lists it
 * as server-wide): the path, not the host, names the organization, and that organization's
 * webhook secret checks the signature before anything is read.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/payments/stripe/webhook/[organization]">) {
  const { organization } = await ctx.params;
  return receiveStripeWebhook(request, organization);
}
