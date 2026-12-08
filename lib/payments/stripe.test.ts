import { describe, expect, it } from "vitest";
import { signStripePayload, stripe, verifyStripeSignature } from "./stripe";
import { PaymentProviderError, WebhookSignatureError } from "./types";

const SECRET = "whsec_test_secret";
const NOW = Date.parse("2026-12-07T12:00:00Z");

type Call = { url: string; method?: string; headers: Record<string, string>; body: URLSearchParams };

function fakeFetch(respond: (call: Call) => { status?: number; json?: unknown; text?: string }) {
  const calls: Call[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method, headers: init?.headers as Record<string, string>, body: new URLSearchParams((init?.body as string) ?? "") };
    calls.push(call);
    const { status = 200, json, text } = respond(call);
    return new Response(text ?? JSON.stringify(json ?? {}), { status });
  };
  return { calls, ctx: { secretKey: "sk_test_123", fetch, apiBase: "https://stripe.test" } };
}

const event = (type: string, object: Record<string, unknown>) => JSON.stringify({ id: "evt_1", type, data: { object } });
const headersFor = (body: string, now = NOW) => new Headers({ "stripe-signature": signStripePayload(body, SECRET, now) });

describe("stripe.createCheckout", () => {
  it("creates a payment-mode session with the price, the booking reference and an idempotency key", async () => {
    const { calls, ctx } = fakeFetch(() => ({ json: { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" } }));
    const result = await stripe.createCheckout(ctx, {
      paymentId: "pay1",
      bookingUid: "uid1",
      description: "Intro call",
      amount: 2500,
      currency: "EUR",
      customerEmail: "grace@example.com",
      locale: "de",
      successUrl: "https://meet.example/booking/uid1?paid=1",
      cancelUrl: "https://meet.example/booking/uid1",
      expiresAt: NOW + 31 * 60_000,
    });
    expect(result).toEqual({ redirectUrl: "https://checkout.stripe.com/c/pay/cs_test_1", externalId: "cs_test_1" });
    const [call] = calls;
    expect(call.url).toBe("https://stripe.test/v1/checkout/sessions");
    expect(call.method).toBe("POST");
    expect(call.headers.authorization).toBe("Bearer sk_test_123");
    expect(call.headers["idempotency-key"]).toBe("checkout:pay1");
    expect(Object.fromEntries(call.body)).toMatchObject({
      mode: "payment",
      "line_items[0][price_data][currency]": "eur",
      "line_items[0][price_data][unit_amount]": "2500",
      "line_items[0][price_data][product_data][name]": "Intro call",
      "line_items[0][quantity]": "1",
      customer_email: "grace@example.com",
      client_reference_id: "uid1",
      "metadata[bookingUid]": "uid1",
      "metadata[paymentId]": "pay1",
      expires_at: String(Math.floor((NOW + 31 * 60_000) / 1000)),
      locale: "de",
    });
  });

  it("uses the automatic locale for languages Checkout is not told about", async () => {
    const { calls, ctx } = fakeFetch(() => ({ json: { id: "cs_1", url: "https://x" } }));
    await stripe.createCheckout(ctx, {
      paymentId: "p",
      bookingUid: "u",
      description: "d",
      amount: 100,
      currency: "USD",
      customerEmail: "a@b.co",
      successUrl: "https://s",
      cancelUrl: "https://c",
      expiresAt: NOW,
    });
    expect(calls[0].body.get("locale")).toBe("auto");
  });

  it("reports 4xx as a configuration error and 5xx or network trouble as retryable", async () => {
    const input = { paymentId: "p", bookingUid: "u", description: "d", amount: 100, currency: "USD", customerEmail: "a@b.co", successUrl: "https://s", cancelUrl: "https://c", expiresAt: NOW };
    const bad = fakeFetch(() => ({ status: 401, json: { error: { message: "Invalid API Key provided" } } }));
    await expect(stripe.createCheckout(bad.ctx, input)).rejects.toMatchObject({ retryable: false, status: 401, message: "Stripe: Invalid API Key provided" });
    const down = fakeFetch(() => ({ status: 503, text: "<html>busy</html>" }));
    await expect(stripe.createCheckout(down.ctx, input)).rejects.toMatchObject({ retryable: true, status: 503 });
    const offline = { secretKey: "sk_test_1", fetch: async () => Promise.reject(new Error("ECONNRESET")) };
    await expect(stripe.createCheckout(offline, input)).rejects.toBeInstanceOf(PaymentProviderError);
  });
});

describe("stripe.getCheckout and expireCheckout", () => {
  it("maps a paid, an open and an expired session", async () => {
    const { ctx } = fakeFetch((c) =>
      c.url.endsWith("cs_paid")
        ? { json: { id: "cs_paid", status: "complete", payment_status: "paid", payment_intent: "pi_1", amount_total: 2500, currency: "eur" } }
        : c.url.endsWith("cs_open")
          ? { json: { id: "cs_open", status: "open", payment_status: "unpaid" } }
          : { json: { id: "cs_old", status: "expired", payment_status: "unpaid" } },
    );
    expect(await stripe.getCheckout(ctx, "cs_paid")).toEqual({ status: "paid", externalPaymentId: "pi_1", amount: 2500, currency: "EUR" });
    expect(await stripe.getCheckout(ctx, "cs_open")).toEqual({ status: "open" });
    expect(await stripe.getCheckout(ctx, "cs_old")).toEqual({ status: "expired" });
  });

  it("treats a session that is no longer open as already finished", async () => {
    const { calls, ctx } = fakeFetch(() => ({ status: 400, json: { error: { message: "Only Checkout Sessions with a status in [\"open\"] can be expired." } } }));
    await expect(stripe.expireCheckout(ctx, "cs_1")).resolves.toBeUndefined();
    expect(calls[0].url).toBe("https://stripe.test/v1/checkout/sessions/cs_1/expire");
    const denied = fakeFetch(() => ({ status: 401, json: { error: { message: "no" } } }));
    await expect(stripe.expireCheckout(denied.ctx, "cs_1")).rejects.toBeInstanceOf(PaymentProviderError);
  });
});

describe("stripe.refund", () => {
  it("refunds the amount against the payment intent with the caller's idempotency key", async () => {
    const { calls, ctx } = fakeFetch(() => ({ json: { id: "re_1", status: "succeeded" } }));
    await stripe.refund(ctx, { externalPaymentId: "pi_1", amount: 1250, idempotencyKey: "refund:pay1:1250" });
    expect(calls[0].url).toBe("https://stripe.test/v1/refunds");
    expect(calls[0].headers["idempotency-key"]).toBe("refund:pay1:1250");
    expect(Object.fromEntries(calls[0].body)).toMatchObject({ payment_intent: "pi_1", amount: "1250" });
  });
});

describe("stripe.parseWebhook", () => {
  it("accepts a correctly signed completed checkout as paid", () => {
    const body = event("checkout.session.completed", { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", amount_total: 2500, currency: "eur" });
    expect(stripe.parseWebhook(body, headersFor(body), SECRET, NOW)).toEqual({
      type: "paid",
      externalId: "cs_1",
      externalPaymentId: "pi_1",
      amount: 2500,
      currency: "EUR",
    });
  });

  it("waits for a delayed method's success instead of the unpaid completion", () => {
    const unpaid = event("checkout.session.completed", { id: "cs_1", payment_status: "unpaid" });
    expect(stripe.parseWebhook(unpaid, headersFor(unpaid), SECRET, NOW)).toBeNull();
    const later = event("checkout.session.async_payment_succeeded", { id: "cs_1", payment_status: "paid", payment_intent: { id: "pi_2" }, amount_total: 900, currency: "usd" });
    expect(stripe.parseWebhook(later, headersFor(later), SECRET, NOW)).toMatchObject({ type: "paid", externalPaymentId: "pi_2", currency: "USD" });
  });

  it("maps expiry, failure and refunds, and ignores other events", () => {
    const cases: [string, Record<string, unknown>, unknown][] = [
      ["checkout.session.expired", { id: "cs_1" }, { type: "expired", externalId: "cs_1" }],
      ["checkout.session.async_payment_failed", { id: "cs_1" }, { type: "failed", externalId: "cs_1" }],
      ["charge.refunded", { payment_intent: "pi_1", amount_refunded: 500 }, { type: "refunded", externalPaymentId: "pi_1", amountRefunded: 500 }],
      ["customer.created", { id: "cus_1" }, null],
    ];
    for (const [type, object, expected] of cases) {
      const body = event(type, object);
      expect(stripe.parseWebhook(body, headersFor(body), SECRET, NOW)).toEqual(expected);
    }
  });

  it("refuses a missing, wrong, tampered or stale signature", () => {
    const body = event("checkout.session.completed", { id: "cs_1", payment_status: "paid" });
    expect(() => stripe.parseWebhook(body, new Headers(), SECRET, NOW)).toThrow(WebhookSignatureError);
    expect(() => stripe.parseWebhook(body, headersFor(body), "whsec_other", NOW)).toThrow(WebhookSignatureError);
    expect(() => stripe.parseWebhook(body.replace("cs_1", "cs_2"), headersFor(body), SECRET, NOW)).toThrow(WebhookSignatureError);
    expect(() => stripe.parseWebhook(body, headersFor(body, NOW - 301_000), SECRET, NOW)).toThrow(/tolerance/);
    expect(() => verifyStripeSignature(body, "t=abc", SECRET, NOW)).toThrow(/malformed/);
  });

  it("accepts any of several v1 signatures (secret rotation)", () => {
    const body = event("checkout.session.expired", { id: "cs_1" });
    const good = signStripePayload(body, SECRET, NOW);
    const t = good.split(",")[0];
    const header = `${t},v1=${"0".repeat(64)},${good.split(",")[1]}`;
    expect(() => verifyStripeSignature(body, header, SECRET, NOW)).not.toThrow();
  });
});

describe("stripe.keyMode", () => {
  it("tells test keys from live keys", () => {
    expect(stripe.keyMode("sk_test_abc")).toBe("test");
    expect(stripe.keyMode("rk_live_abc")).toBe("live");
    expect(stripe.keyMode("pk_test_abc")).toBeNull();
  });
});
