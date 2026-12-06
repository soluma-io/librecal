import { describe, expect, it } from "vitest";
import { SETTINGS_TABS, tabsWithErrors } from "./sections";

describe("settings tabs", () => {
  it("are Profile, Region & time, Appearance, Booking, Security and Danger zone, in that order", () => {
    expect(SETTINGS_TABS.map((t) => t.label)).toEqual(["Profile", "Region & time", "Appearance", "Booking", "Security", "Danger zone"]);
  });

  it("name the tabs holding a refused field", () => {
    expect(tabsWithErrors({ username: "taken", theme: "bad" })).toEqual(new Set(["profile", "appearance"]));
    expect(tabsWithErrors({})).toEqual(new Set());
  });
});
