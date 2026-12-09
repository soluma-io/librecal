import { z } from "zod";

/**
 * The Stripe keys an administrator enters under Settings > Payments (PAY-001). The shapes match
 * STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in lib/env.ts: a secret or restricted key, test or
 * live, and the endpoint's signing secret.
 */
export const paymentKeysSchema = z.object({
  secretKey: z
    .string()
    .trim()
    .max(255)
    .regex(/^(sk|rk)_(test|live)_\S+$/, "Enter a Stripe secret key (sk_…) or restricted key (rk_…)"),
  webhookSecret: z
    .string()
    .trim()
    .max(255)
    .regex(/^whsec_\S+$/, "Enter the webhook signing secret (whsec_…)"),
});

export type PaymentKeys = z.infer<typeof paymentKeysSchema>;

/**
 * Where Stripe sends an organization's events: its primary origin and its own path (ADR-0023). An
 * administrator adds this endpoint in the Stripe Dashboard.
 */
export const webhookEndpoint = (origin: string, organizationId: string) =>
  `${origin.replace(/\/+$/, "")}/api/payments/stripe/webhook/${encodeURIComponent(organizationId)}`;

/** The events the endpoint must subscribe to (lib/payments/stripe.ts reads them). */
export const STRIPE_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
] as const;
