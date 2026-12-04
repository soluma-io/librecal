import { describe, expect, it } from "vitest";
import { oooFormSchema } from "./schemas";

const base = { startDate: "2026-10-05", endDate: "2026-10-09" };

describe("oooFormSchema", () => {
  it("applies defaults", () => {
    expect(oooFormSchema.parse(base)).toEqual({ ...base, reason: "unspecified", notes: null, forwardToUserId: null });
  });

  it("accepts a single-day entry", () => {
    expect(oooFormSchema.safeParse({ startDate: "2026-10-05", endDate: "2026-10-05" }).success).toBe(true);
  });

  it("rejects an end date before the start date", () => {
    const r = oooFormSchema.safeParse({ startDate: "2026-10-09", endDate: "2026-10-05" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(["endDate"]);
  });

  it("rejects notes over 280 characters and accepts exactly 280", () => {
    expect(oooFormSchema.safeParse({ ...base, notes: "x".repeat(281) }).success).toBe(false);
    expect(oooFormSchema.safeParse({ ...base, notes: "x".repeat(280) }).success).toBe(true);
  });

  it("rejects malformed and impossible dates and unknown reasons", () => {
    expect(oooFormSchema.safeParse({ ...base, startDate: "2026-02-30" }).success).toBe(false);
    expect(oooFormSchema.safeParse({ ...base, endDate: "10/09/2026" }).success).toBe(false);
    expect(oooFormSchema.safeParse({ ...base, reason: "party" }).success).toBe(false);
  });
});
