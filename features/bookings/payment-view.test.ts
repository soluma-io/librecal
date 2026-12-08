import { describe, expect, it } from "vitest";
import { HOUR_MS } from "@/lib/payments/money";
import { paidMoney, payNowUrl, paymentFact, refundIfCancelledNow, releasedUnpaid } from "./payment-view";

const pay = (patch: Partial<Parameters<typeof paymentFact>[0]> = {}) => ({
  amount: 5000,
  currency: "EUR",
  status: "paid" as const,
  refundedAmount: 0,
  ...patch,
});

describe("paymentFact", () => {
  it("picks the wording from the payment's state", () => {
    expect(paymentFact(pay(), "en")).toEqual({ key: "paid", amount: "€50.00", refunded: "€0.00" });
    expect(paymentFact(pay({ status: "refunded", refundedAmount: 5000 }), "en").key).toBe("refunded");
    expect(paymentFact(pay({ status: "partially_refunded", refundedAmount: 2500 }), "en")).toEqual({ key: "partlyRefunded", amount: "€50.00", refunded: "€25.00" });
    expect(paymentFact(pay({ status: "pending" }), "en").key).toBe("due");
    expect(paymentFact(pay({ status: "expired" }), "en").key).toBe("notPaid");
    expect(paymentFact(pay({ status: "failed" }), "en").key).toBe("notPaid");
    // Cancelled before the checkout closed: nothing will be due any more.
    expect(paymentFact(pay({ status: "pending" }), "en", false).key).toBe("notPaid");
  });

  it("formats in the page's language", () => {
    expect(paymentFact(pay(), "de").amount.replace(/\s/g, " ")).toBe("50,00 €");
  });
});

describe("releasedUnpaid", () => {
  it("is a system cancellation of a booking whose payment never came in", () => {
    const cancelled = { status: "cancelled", cancelledBy: "system" };
    expect(releasedUnpaid(cancelled, pay({ status: "expired" }))).toBe(true);
    expect(releasedUnpaid(cancelled, pay({ status: "failed" }))).toBe(true);
    expect(releasedUnpaid(cancelled, pay())).toBe(false);
    expect(releasedUnpaid(cancelled, null)).toBe(false);
    expect(releasedUnpaid({ status: "cancelled", cancelledBy: "attendee" }, pay({ status: "expired" }))).toBe(false);
  });
});

describe("payNowUrl", () => {
  const now = Date.parse("2026-12-07T10:00:00Z");
  const pending = pay({ status: "pending" });
  const p = { ...pending, checkoutUrl: "https://checkout.example/c/1", holdUntil: new Date(now + 60_000) };
  const awaiting = { status: "awaiting_payment", cancelledBy: null };

  it("links the checkout while the hold lasts", () => {
    expect(payNowUrl(awaiting, p, now)).toBe("https://checkout.example/c/1");
  });

  it("offers nothing once the hold is over, the booking moved on or there is no checkout", () => {
    expect(payNowUrl(awaiting, { ...p, holdUntil: new Date(now) }, now)).toBeNull();
    expect(payNowUrl({ status: "accepted", cancelledBy: null }, p, now)).toBeNull();
    expect(payNowUrl(awaiting, { ...p, checkoutUrl: null }, now)).toBeNull();
    expect(payNowUrl(awaiting, { ...p, status: "paid" }, now)).toBeNull();
    expect(payNowUrl(awaiting, null, now)).toBeNull();
  });
});

describe("refundIfCancelledNow", () => {
  const startAt = Date.parse("2026-12-10T10:00:00Z");

  it("applies the host's policy to a cancellation by the booker now", () => {
    expect(refundIfCancelledNow({ payment: pay(), policy: { kind: "full" }, startAt, now: startAt - HOUR_MS })).toBe(5000);
    expect(refundIfCancelledNow({ payment: pay(), policy: { kind: "none" }, startAt, now: startAt - 100 * HOUR_MS })).toBe(0);
    const notice = { kind: "notice", hours: 24, latePercent: 50 } as const;
    expect(refundIfCancelledNow({ payment: pay(), policy: notice, startAt, now: startAt - 48 * HOUR_MS })).toBe(5000);
    expect(refundIfCancelledNow({ payment: pay(), policy: notice, startAt, now: startAt - HOUR_MS })).toBe(2500);
  });

  it("says nothing when nothing was paid or a refund was already made", () => {
    expect(refundIfCancelledNow({ payment: null, policy: { kind: "full" }, startAt, now: 0 })).toBeNull();
    expect(refundIfCancelledNow({ payment: pay({ status: "pending" }), policy: { kind: "full" }, startAt, now: 0 })).toBeNull();
    expect(refundIfCancelledNow({ payment: pay({ status: "partially_refunded", refundedAmount: 1 }), policy: { kind: "full" }, startAt, now: 0 })).toBeNull();
  });
});

describe("paidMoney", () => {
  it("only names money that came in", () => {
    expect(paidMoney(pay())).toEqual({ amount: 5000, refunded: 0, currency: "EUR" });
    expect(paidMoney(pay({ status: "refunded", refundedAmount: 5000 }))).toEqual({ amount: 5000, refunded: 5000, currency: "EUR" });
    expect(paidMoney(pay({ status: "pending" }))).toBeNull();
    expect(paidMoney(pay({ status: "expired" }))).toBeNull();
    expect(paidMoney(null)).toBeNull();
  });
});
