import { describe, expect, it } from "vitest";
import { SETTINGS_TABS, tabsWithErrors } from "./sections";

describe("settings tabs", () => {
  it("are Profile, Region & time, Appearance, Booking, Security, Apps and Danger zone, in that order", () => {
    expect(SETTINGS_TABS.map((t) => t.label)).toEqual(["Profile", "Region & time", "Appearance", "Booking", "Security", "Apps", "Danger zone"]);
  });

  it("hold no saved field on the read-only Apps tab", () => {
    const fields = { name: "x", username: "x", timeZone: "x", locale: "x", weekStart: "x", timeFormat: "x", theme: "x", allowDynamicGroup: "x" };
    expect(tabsWithErrors(fields).has("apps")).toBe(false);
  });

  it("name the tabs holding a refused field", () => {
    expect(tabsWithErrors({ username: "taken", theme: "bad" })).toEqual(new Set(["profile", "appearance"]));
    expect(tabsWithErrors({})).toEqual(new Set());
  });
});
