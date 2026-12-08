import { describe, expect, it } from "vitest";
import { apiPayment, type HostPayment, paymentChip, paymentLine, paymentState } from "./host-view";
import { paymentKeysSchema, STRIPE_WEBHOOK_EVENTS, webhookEndpoint } from "./schemas";

const p = (patch: Partial<HostPayment> = {}): HostPayment => ({ amount: 5000, currency: "EUR", status: "paid", refundedAmount: 0, ...patch });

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
    expect(paymentChip(p(), "en")).toEqual({ state: "paid", amount: "€50.00" });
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

  it("shows the API the amounts and status only", () => {
    expect(apiPayment({ ...p(), checkoutUrl: "https://checkout.stripe.com/x" } as HostPayment)).toEqual({ amount: 5000, currency: "EUR", status: "paid", refundedAmount: 0 });
    expect(apiPayment(null)).toBeNull();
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

  it("names the webhook endpoint under the app's address and the five events it needs", () => {
    expect(webhookEndpoint("https://cal.example.com/")).toBe("https://cal.example.com/api/payments/stripe/webhook");
    expect(STRIPE_WEBHOOK_EVENTS).toHaveLength(5);
  });
});
