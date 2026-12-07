import { describe, expect, it } from "vitest";
import { askedSettingsTab, SETTINGS_TABS, tabsWithErrors } from "./sections";

describe("settings tabs", () => {
  it("are Profile, Region & time, Appearance, Booking, Security, Integrations and Danger zone, in that order", () => {
    expect(SETTINGS_TABS.map((t) => t.label)).toEqual(["Profile", "Region & time", "Appearance", "Booking", "Security", "Integrations", "Danger zone"]);
  });

  it("open Integrations for the old address ?tab=apps, and leave other tabs alone", () => {
    expect(askedSettingsTab("apps")).toBe("integrations");
    expect(askedSettingsTab("region")).toBe("region");
    expect(askedSettingsTab(null)).toBeNull();
  });

  it("hold no saved field on the read-only Integrations tab", () => {
    const fields = { name: "x", username: "x", timeZone: "x", locale: "x", weekStart: "x", timeFormat: "x", theme: "x", allowDynamicGroup: "x" };
    expect(tabsWithErrors(fields).has("integrations")).toBe(false);
  });

  it("name the tabs holding a refused field", () => {
    expect(tabsWithErrors({ username: "taken", theme: "bad" })).toEqual(new Set(["profile", "appearance"]));
    expect(tabsWithErrors({})).toEqual(new Set());
  });
});
