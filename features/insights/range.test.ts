import { describe, expect, it } from "vitest";
import { bucketFor, dayCount, previousPeriod, rangeOf } from "./range";

describe("previousPeriod", () => {
  it("is the same number of days directly before", () => {
    expect(previousPeriod("2026-10-05", "2026-10-11")).toEqual({ from: "2026-09-28", to: "2026-10-04" });
    expect(previousPeriod("2026-10-05", "2026-10-05")).toEqual({ from: "2026-10-04", to: "2026-10-04" });
  });
  it("crosses month and year ends", () => {
    expect(previousPeriod("2026-01-01", "2026-01-31")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(previousPeriod("2024-03-01", "2024-03-02")).toEqual({ from: "2024-02-28", to: "2024-02-29" });
  });
});

describe("dayCount and bucketFor", () => {
  it("counts days inclusively", () => {
    expect(dayCount("2026-10-05", "2026-10-05")).toBe(1);
    expect(dayCount("2026-10-01", "2026-10-31")).toBe(31);
  });
  it("picks the bucket by span", () => {
    expect(bucketFor(1)).toBe("day");
    expect(bucketFor(31)).toBe("day");
    expect(bucketFor(32)).toBe("week");
    expect(bucketFor(120)).toBe("week");
    expect(bucketFor(121)).toBe("month");
  });
});

describe("rangeOf", () => {
  it("turns inclusive local dates into a half-open instant range", () => {
    expect(rangeOf("2026-10-05", "2026-10-05", "UTC")).toEqual({ start: Date.parse("2026-10-05T00:00:00Z"), end: Date.parse("2026-10-06T00:00:00Z"), tz: "UTC" });
    const ist = rangeOf("2026-10-05", "2026-10-05", "Asia/Kolkata");
    expect(ist.start).toBe(Date.parse("2026-10-04T18:30:00Z"));
    expect(ist.end).toBe(Date.parse("2026-10-05T18:30:00Z"));
  });
});
