import { describe, expect, it } from "vitest";
import { formatMoney, fromMinorUnits, HOUR_MS, refundAmount, toMinorUnits } from "./money";

describe("minor units", () => {
  it("parses amounts with a dot or a comma, within the currency's digits", () => {
    expect(toMinorUnits("12.5", "EUR")).toBe(1250);
    expect(toMinorUnits("12,50", "EUR")).toBe(1250);
    expect(toMinorUnits("7", "USD")).toBe(700);
    expect(toMinorUnits("500", "JPY")).toBe(500);
    expect(toMinorUnits("5.5", "JPY")).toBeNull();
    expect(toMinorUnits("1.234", "EUR")).toBeNull();
    expect(toMinorUnits("-1", "EUR")).toBeNull();
    expect(toMinorUnits("abc", "EUR")).toBeNull();
  });

  it("prints amounts back for editing", () => {
    expect(fromMinorUnits(1250, "EUR")).toBe("12.50");
    expect(fromMinorUnits(500, "JPY")).toBe("500");
  });

  it("formats in the reader's language", () => {
    expect(formatMoney(1250, "EUR", "en")).toBe("€12.50");
    expect(formatMoney(1250, "EUR", "de").replace(/\s/g, " ")).toBe("12,50 €");
    expect(formatMoney(500, "JPY", "en")).toBe("¥500");
  });
});

describe("refundAmount", () => {
  const start = Date.parse("2026-12-10T10:00:00Z");
  const base = { paid: 5000, startAt: start };

  it("refunds in full whenever the host, the system or a decline cancels", () => {
    for (const by of ["host", "system", "rejected"] as const) {
      expect(refundAmount({ ...base, policy: { kind: "none" }, by, cancelledAt: start - 1 })).toBe(5000);
    }
  });

  it("follows the policy when the booker cancels", () => {
    expect(refundAmount({ ...base, policy: { kind: "full" }, by: "attendee", cancelledAt: start - 1 })).toBe(5000);
    expect(refundAmount({ ...base, policy: { kind: "none" }, by: "attendee", cancelledAt: start - 100 * HOUR_MS })).toBe(0);
    const notice = { kind: "notice", hours: 24, latePercent: 50 } as const;
    expect(refundAmount({ ...base, policy: notice, by: "attendee", cancelledAt: start - 24 * HOUR_MS })).toBe(5000);
    expect(refundAmount({ ...base, policy: notice, by: "attendee", cancelledAt: start - 23 * HOUR_MS })).toBe(2500);
    expect(refundAmount({ ...base, paid: 999, policy: { ...notice, latePercent: 33 }, by: "attendee", cancelledAt: start })).toBe(329);
  });
});
