import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stripe } from "@/lib/payments/stripe";
import type { PaymentContext } from "@/lib/payments/types";

/**
 * Contract tests (PAY-001): every request the Stripe adapter sends is checked by stripe-mock,
 * Stripe's own mock server, against Stripe's OpenAPI description (unknown or malformed parameters
 * fail). Set STRIPE_MOCK_URL to use a running stripe-mock instead of starting one.
 */

let container: StartedTestContainer | undefined;
let ctx: PaymentContext;

beforeAll(async () => {
  let base = process.env.STRIPE_MOCK_URL;
  if (!base) {
    container = await new GenericContainer("stripe/stripe-mock:v0.206.0").withExposedPorts(12111).withWaitStrategy(Wait.forListeningPorts()).start();
    base = `http://${container.getHost()}:${container.getMappedPort(12111)}`;
  }
  ctx = { secretKey: "sk_test_contract", fetch: (url, init) => fetch(url, init), apiBase: base };
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

describe("Stripe adapter against stripe-mock", () => {
  it("creates a Checkout Session Stripe accepts", async () => {
    const result = await stripe.createCheckout(ctx, {
      paymentId: "pay_contract",
      bookingUid: "uid_contract",
      description: "Intro call",
      amount: 2500,
      currency: "EUR",
      customerEmail: "grace@example.com",
      locale: "de",
      successUrl: "https://meet.example/booking/uid_contract?token=t&paid=1",
      cancelUrl: "https://meet.example/booking/uid_contract?token=t",
      expiresAt: Date.now() + 31 * 60_000,
    });
    expect(result.externalId).toMatch(/^cs_/);
    expect(result.redirectUrl).toMatch(/^https:\/\//);
  });

  it("reads a Checkout Session", async () => {
    const state = await stripe.getCheckout(ctx, "cs_test_contract");
    expect(["open", "paid", "expired"]).toContain(state.status);
  });

  it("expires a Checkout Session", async () => {
    await expect(stripe.expireCheckout(ctx, "cs_test_contract")).resolves.toBeUndefined();
  });

  it("refunds a payment", async () => {
    await expect(stripe.refund(ctx, { externalPaymentId: "pi_contract", amount: 1250, idempotencyKey: "refund:contract" })).resolves.toBeUndefined();
  });

  it("rejects a parameter Stripe doesn't know, so the checks above mean something", async () => {
    const response = await fetch(`${ctx.apiBase}/v1/refunds`, {
      method: "POST",
      headers: { authorization: `Bearer ${ctx.secretKey}`, "content-type": "application/x-www-form-urlencoded" },
      body: "payment_intent=pi_1&not_a_stripe_field=1",
    });
    expect(response.status).toBe(400);
  });
});
