import { describe, expect, it } from "vitest";
import { initials, weekdayName, zoneClock } from "./display";

describe("initials", () => {
  it("takes the first letters of the first and last word", () => {
    expect(initials("Erin Example")).toBe("EE");
    expect(initials("  ada   king lovelace ")).toBe("AL");
  });

  it("handles single words and empty names", () => {
    expect(initials("cher")).toBe("C");
    expect(initials("   ")).toBe("?");
  });
});

describe("zoneClock", () => {
  const now = new Date("2026-09-29T18:30:00Z");

  it("gives the offset and the 24-hour wall time", () => {
    expect(zoneClock("Europe/Istanbul", now, false, "en")).toEqual({ offset: "GMT+3", time: "21:30" });
  });

  it("gives 12-hour time when asked", () => {
    expect(zoneClock("Europe/Istanbul", now, true, "en")).toEqual({ offset: "GMT+3", time: "9:30 PM" });
  });

  it("writes the time the way the language does", () => {
    expect(zoneClock("Europe/Berlin", now, true, "de")?.time).toMatch(/^8:30\s?PM$/i);
    expect(zoneClock("Europe/Berlin", now, false, "de")).toEqual({ offset: "GMT+2", time: "20:30" });
  });

  it("handles UTC and half-hour offsets", () => {
    expect(zoneClock("UTC", now, false, "en")?.time).toBe("18:30");
    expect(zoneClock("Asia/Kolkata", now, false, "en")).toEqual({ offset: "GMT+5:30", time: "00:00" });
  });

  it("returns nothing for an unknown zone", () => {
    expect(zoneClock("Not/AZone", now, false, "en")).toBeNull();
  });
});

describe("weekdayName", () => {
  it("names the week-start days in the page's language", () => {
    expect([0, 1, 6].map((day) => weekdayName(day, "en"))).toEqual(["Sunday", "Monday", "Saturday"]);
    expect([0, 1, 6].map((day) => weekdayName(day, "de"))).toEqual(["Sonntag", "Montag", "Samstag"]);
  });
});
