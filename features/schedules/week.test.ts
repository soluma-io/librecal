import { describe, expect, it } from "vitest";
import {
  copyDay,
  dayOrder,
  eventTypeCountLabel,
  nextRange,
  overrideDay,
  type Rule,
  scheduleLine,
  toMinutes,
  upcomingOverrides,
  weekdayName,
  weeklyHours,
  weeklyMinutes,
} from "./week";

const weekdays = (start: string, end: string, days = [1, 2, 3, 4, 5]): Rule[] =>
  days.map((weekday) => ({ weekday, start, end }));

describe("toMinutes", () => {
  it("reads HH:mm and treats a 00:00 end as midnight", () => {
    expect(toMinutes("09:30")).toBe(570);
    expect(toMinutes("00:00")).toBe(0);
    expect(toMinutes("00:00", { end: true })).toBe(1440);
  });
});

describe("dayOrder", () => {
  it("starts the week on the host's first day", () => {
    expect(dayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(dayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe("weeklyMinutes / hoursPerWeek", () => {
  it("adds up the week, counting overlaps once", () => {
    expect(weeklyMinutes(weekdays("09:00", "17:00"))).toBe(40 * 60);
    expect(
      weeklyMinutes([
        { weekday: 1, start: "09:00", end: "12:00" },
        { weekday: 1, start: "11:00", end: "13:00" },
        { weekday: 2, start: "22:00", end: "00:00" },
      ]),
    ).toBe(6 * 60);
  });

  it("rounds the total to a tenth of an hour", () => {
    expect(weeklyHours(37 * 60)).toBe(37);
    expect(weeklyHours(450)).toBe(7.5);
    expect(weeklyHours(0)).toBe(0);
  });
});

describe("scheduleLine", () => {
  it("summarises days, hours and usage", () => {
    expect(scheduleLine(weekdays("09:00", "17:00"), 1, 4)).toBe("Mon – Fri · 09:00 – 17:00 · 4 event types");
    expect(scheduleLine([], 1, 1)).toBe("No working days · 1 event type");
    expect(eventTypeCountLabel(0)).toBe("0 event types");
  });
});

describe("nextRange", () => {
  it("offers working hours on an empty day and the next hour otherwise", () => {
    expect(nextRange([])).toEqual({ start: "09:00", end: "17:00" });
    expect(nextRange([{ start: "09:00", end: "12:00" }])).toEqual({ start: "12:00", end: "13:00" });
    expect(nextRange([{ start: "20:00", end: "23:30" }])).toEqual({ start: "23:30", end: "00:00" });
  });

  it("returns null when the day is full", () => {
    expect(nextRange([{ start: "09:00", end: "00:00" }])).toBeNull();
    expect(nextRange([{ start: "09:00", end: "23:50" }])).toBeNull();
  });
});

describe("copyDay", () => {
  it("replaces the target days with the source day's ranges", () => {
    const rules: Rule[] = [
      { weekday: 1, start: "09:00", end: "12:00" },
      { weekday: 1, start: "13:00", end: "17:00" },
      { weekday: 2, start: "10:00", end: "11:00" },
      { weekday: 5, start: "08:00", end: "09:00" },
    ];
    expect(copyDay(rules, 1, [1, 2, 6])).toEqual([
      { weekday: 1, start: "09:00", end: "12:00" },
      { weekday: 1, start: "13:00", end: "17:00" },
      { weekday: 2, start: "09:00", end: "12:00" },
      { weekday: 2, start: "13:00", end: "17:00" },
      { weekday: 5, start: "08:00", end: "09:00" },
      { weekday: 6, start: "09:00", end: "12:00" },
      { weekday: 6, start: "13:00", end: "17:00" },
    ]);
  });

  it("copies an unavailable day as unavailable", () => {
    expect(copyDay(weekdays("09:00", "17:00"), 0, [1, 2])).toEqual(weekdays("09:00", "17:00", [3, 4, 5]));
  });
});

describe("overrideDay / upcomingOverrides", () => {
  it("builds the date tile without time zone drift, in the locale", () => {
    expect(overrideDay("2026-10-02", "en")).toEqual({ month: "Oct", monthLong: "October", day: 2, weekday: "Friday" });
    expect(overrideDay("2027-01-31", "en")).toMatchObject({ month: "Jan", weekday: "Sunday" });
    expect(overrideDay("2026-12-25", "de")).toMatchObject({ monthLong: "Dezember", day: 25, weekday: "Freitag" });
  });

  it("names a weekday, 0 = Sunday", () => {
    expect(weekdayName(0, "en")).toBe("Sunday");
    expect(weekdayName(1, "en", "short")).toBe("Mon");
    expect(weekdayName(1, "de")).toBe("Montag");
  });

  it("counts overrides from today on", () => {
    expect(
      upcomingOverrides([{ date: "2026-09-28" }, { date: "2026-09-29" }, { date: "2026-10-09" }], "2026-09-29"),
    ).toBe(2);
  });
});
