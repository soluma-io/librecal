import { describe, expect, it } from "vitest";
import { resolveSettingsSection, SETTINGS_SECTIONS, sectionsWithErrors } from "./sections";

describe("settings sections", () => {
  it("lists the five sections in order, Delete account last", () => {
    expect(SETTINGS_SECTIONS.map((s) => s.label)).toEqual(["Profile", "Region and time", "Appearance", "Booking", "Delete account"]);
  });

  it("shows the named section, else the first", () => {
    expect(resolveSettingsSection("region")).toBe("region");
    expect(resolveSettingsSection("nope")).toBe("profile");
    expect(resolveSettingsSection(undefined)).toBe("profile");
    expect(resolveSettingsSection(["booking", "region"])).toBe("booking");
  });
});

describe("sections with errors", () => {
  it("names each section holding a field the server rejected, in page order", () => {
    expect(sectionsWithErrors({ theme: "x", username: "y", timeZone: "z" })).toEqual(["profile", "region", "appearance"]);
    expect(sectionsWithErrors({ allowDynamicGroup: "x" })).toEqual(["booking"]);
    expect(sectionsWithErrors({})).toEqual([]);
    expect(sectionsWithErrors({ unknown: "x" })).toEqual([]);
  });
});
