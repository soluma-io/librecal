import { describe, expect, it } from "vitest";
import { apiPayment, type HostPayment, needsReview, paymentChip, paymentLine, paymentReview, paymentState } from "./host-view";
import { paymentKeysSchema, STRIPE_WEBHOOK_EVENTS, webhookEndpoint } from "./schemas";

const p = (patch: Partial<HostPayment> = {}): HostPayment => ({
  id: "pay1",
  amount: 5000,
  currency: "EUR",
  status: "paid",
  refundedAmount: 0,
  expectedAmount: null,
  expectedCurrency: null,
  reviewedAt: null,
  ...patch,
});
const charged = (patch: Partial<HostPayment> = {}) => p({ amount: 4500, expectedAmount: 5000, expectedCurrency: "EUR", ...patch });

describe("a booking's payment as the host sees it (PAY-005)", () => {
  it("names each state; a refund counts as soon as it is asked for", () => {
    expect(paymentState(p())).toBe("paid");
    expect(paymentState(p({ status: "pending" }))).toBe("awaitingPayment");
    expect(paymentState(p({ refundedAmount: 2000 }))).toBe("partlyRefunded");
    expect(paymentState(p({ status: "partially_refunded", refundedAmount: 2000 }))).toBe("partlyRefunded");
    expect(paymentState(p({ refundedAmount: 5000 }))).toBe("refunded");
    expect(paymentState(p({ status: "refunded", refundedAmount: 5000 }))).toBe("refunded");
    expect(paymentState(p({ status: "expired" }))).toBe("notPaid");
    expect(paymentState(p({ status: "failed" }))).toBe("notPaid");
  });

  it("gives the row a chip with the amount in the reader's locale, and none without money", () => {
    expect(paymentChip(p(), "en")).toEqual({ state: "paid", amount: "€50.00", review: false });
    expect(paymentChip(p({ currency: "JPY", amount: 5000 }), "en")?.amount).toBe("¥5,000");
    expect(paymentChip(p(), "de")?.amount).toBe("50,00\u00a0€");
    expect(paymentChip(p({ status: "pending" }), "en")?.state).toBe("awaitingPayment");
    expect(paymentChip(p({ status: "expired" }), "en")).toBeNull();
    expect(paymentChip(null, "en")).toBeNull();
    expect(paymentChip(undefined, "en")).toBeNull();
  });

  it("gives the sheet both amounts", () => {
    expect(paymentLine(p({ status: "partially_refunded", refundedAmount: 2500 }), "en")).toEqual({ state: "partlyRefunded", amount: "€50.00", refunded: "€25.00" });
  });

  it("shows the API the amounts, the status and the review, never the ids or the checkout link", () => {
    expect(apiPayment({ ...p(), checkoutUrl: "https://checkout.stripe.com/x" } as HostPayment)).toEqual({
      amount: 5000,
      currency: "EUR",
      status: "paid",
      refundedAmount: 0,
      expectedAmount: null,
      expectedCurrency: null,
      reviewedAt: null,
    });
    expect(apiPayment(charged({ reviewedAt: new Date("2026-10-02T09:00:00Z") }))).toMatchObject({
      amount: 4500,
      expectedAmount: 5000,
      expectedCurrency: "EUR",
      reviewedAt: "2026-10-02T09:00:00.000Z",
    });
    expect(apiPayment(null)).toBeNull();
  });

  it("marks a payment charged at another amount than the price until it is checked", () => {
    expect(needsReview(p())).toBe(false);
    expect(needsReview(charged())).toBe(true);
    expect(needsReview(charged({ reviewedAt: new Date() }))).toBe(false);
    expect(needsReview(null)).toBe(false);
    expect(paymentChip(charged(), "en")).toEqual({ state: "paid", amount: "€45.00", review: true });
    // Refunded or not, it still asks for a check.
    expect(paymentChip(charged({ status: "refunded", refundedAmount: 4500 }), "en")).toMatchObject({ state: "refunded", review: true });
  });

  it("says what was charged and the price, in the reader's locale", () => {
    expect(paymentReview(p(), "en")).toBeNull();
    expect(paymentReview(charged({ reviewedAt: new Date() }), "en")).toBeNull();
    expect(paymentReview(charged(), "en")).toEqual({ charged: "€45.00", price: "€50.00", known: true });
    expect(paymentReview(charged({ amount: 5000, currency: "USD" }), "en")).toEqual({ charged: "$50.00", price: "€50.00", known: true });
    expect(paymentReview(charged(), "de")).toEqual({ charged: "45,00\u00a0€", price: "50,00\u00a0€", known: true });
    // The charge reported couldn't be recorded: the amount still holds the price.
    expect(paymentReview(charged({ amount: 5000 }), "en")).toMatchObject({ known: false, price: "€50.00" });
  });
});

describe("the Stripe keys an administrator enters (PAY-001)", () => {
  it("takes secret and restricted keys, test or live, and a signing secret", () => {
    for (const secretKey of ["sk_test_51Habc", "sk_live_abc", "rk_test_abc", " rk_live_abc "]) {
      expect(paymentKeysSchema.safeParse({ secretKey, webhookSecret: "whsec_abc" }).success).toBe(true);
    }
    expect(paymentKeysSchema.parse({ secretKey: " sk_test_x ", webhookSecret: "whsec_y" }).secretKey).toBe("sk_test_x");
  });

  it("refuses a publishable key, a bare prefix and a wrong signing secret", () => {
    const issues = (input: object) => paymentKeysSchema.safeParse(input).error?.issues.map((i) => i.path.join("."));
    expect(issues({ secretKey: "pk_test_abc", webhookSecret: "whsec_abc" })).toEqual(["secretKey"]);
    expect(issues({ secretKey: "sk_test_", webhookSecret: "whsec_abc" })).toEqual(["secretKey"]);
    expect(issues({ secretKey: "sk_test_abc", webhookSecret: "sk_test_abc" })).toEqual(["webhookSecret"]);
    expect(issues({ secretKey: "sk_test_a b", webhookSecret: "whsec_" })).toEqual(["secretKey", "webhookSecret"]);
  });

  it("names the organization's webhook endpoint under its address and the five events it needs", () => {
    expect(webhookEndpoint("https://cal.example.com/", "default")).toBe("https://cal.example.com/api/payments/stripe/webhook/default");
    expect(webhookEndpoint("https://acme.meet.example", "acme")).toBe("https://acme.meet.example/api/payments/stripe/webhook/acme");
    expect(STRIPE_WEBHOOK_EVENTS).toHaveLength(5);
  });
});
