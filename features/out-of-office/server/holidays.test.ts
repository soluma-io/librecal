import { describe, expect, it } from "vitest";
import { HOLIDAY_COUNTRIES, holidayDates, holidayIntervals } from "./holidays";

describe("holidayDates", () => {
  it("lists Christmas Day for Germany", () => {
    const dates = holidayDates("DE", 2026, 2026);
    expect(dates.map((d) => d.date)).toContain("2026-12-25");
    expect(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.name.length > 0)).toBe(true);
  });

  it("covers every year in the range, in order, without duplicates", () => {
    const dates = holidayDates("US", 2026, 2027).map((d) => d.date);
    expect(dates).toContain("2026-12-25");
    expect(dates).toContain("2027-12-25");
    expect(dates).toEqual([...new Set(dates)].sort());
  });

  it("returns nothing for an unknown country", () => {
    expect(holidayDates("ZZ", 2026, 2026)).toEqual([]);
  });

  it("offers a country list that the data source knows", () => {
    expect(HOLIDAY_COUNTRIES.find((c) => c.code === "DE")?.name).toBe("Germany");
  });
});

describe("holidayIntervals", () => {
  it("is the whole local day in the host's time zone", () => {
    expect(holidayIntervals(["2026-12-25"], "Europe/Berlin")).toEqual([
      { start: Date.parse("2026-12-24T23:00:00Z"), end: Date.parse("2026-12-25T23:00:00Z") },
    ]);
  });

  it("spans 25 hours on a fall-back day", () => {
    const [i] = holidayIntervals(["2026-11-01"], "America/New_York");
    expect((i!.end - i!.start) / 3_600_000).toBe(25);
  });
});
