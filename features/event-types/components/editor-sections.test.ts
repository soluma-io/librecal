import { describe, expect, it } from "vitest";
import { editorSections, resolveSection } from "./editor-sections";

describe("editor sections", () => {
  it("lists the personal edit page's ten sections in order", () => {
    expect(editorSections({ team: false, isNew: false }).map((s) => s.key)).toEqual([
      "basics", "duration", "limits", "locations", "questions", "advanced", "policies", "calendars", "workflows", "links",
    ]);
  });

  it("leaves workflows and single-use links off the new page", () => {
    const keys = editorSections({ team: false, isNew: true }).map((s) => s.key);
    expect(keys).not.toContain("workflows");
    expect(keys).not.toContain("links");
  });

  it("puts hosts or assignment after basics for team event types, and drops calendars and links", () => {
    expect(editorSections({ team: true, isNew: false, managed: false }).map((s) => s.key)).toEqual([
      "basics", "hosts", "duration", "limits", "locations", "questions", "advanced", "policies",
    ]);
    expect(editorSections({ team: true, isNew: false, managed: true })[1]?.key).toBe("assignment");
  });

  it("falls back to the first section, or the given one, for a missing or unknown key", () => {
    const sections = editorSections({ team: false, isNew: false });
    expect(resolveSection("limits", sections)).toBe("limits");
    expect(resolveSection("nope", sections)).toBe("basics");
    expect(resolveSection(undefined, sections)).toBe("basics");
    const team = editorSections({ team: true, isNew: false, managed: false });
    expect(resolveSection(undefined, team, "hosts")).toBe("hosts");
  });
});
