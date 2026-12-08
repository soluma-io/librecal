import { describe, expect, it } from "vitest";
import { translator } from "@/lib/i18n/translator";
import { editorSections, resolveSection } from "./editor-sections";

describe("editor section names", () => {
  it("come from the translator when one is given", () => {
    const t = translator("de", "eventTypes");
    const labels = editorSections({ team: false, isNew: false }, (key) => t(`sections.${key}`)).map((s) => s.label);
    expect(labels.slice(0, 3)).toEqual(["Grundlagen", "Dauer", "Begrenzungen"]);
  });

  it("stay English without one", () => {
    expect(editorSections({ team: false, isNew: true }).map((s) => s.label).slice(0, 2)).toEqual(["Basics", "Duration"]);
  });
});

describe("editor sections", () => {
  it("lists the personal edit page's eleven sections in order", () => {
    expect(editorSections({ team: false, isNew: false }).map((s) => s.key)).toEqual([
      "basics", "duration", "limits", "locations", "questions", "advanced", "policies", "payments", "calendars", "workflows", "links",
    ]);
  });

  it("leaves workflows and single-use links off the new page", () => {
    const keys = editorSections({ team: false, isNew: true }).map((s) => s.key);
    expect(keys).not.toContain("workflows");
    expect(keys).not.toContain("links");
  });

  it("puts hosts or assignment after basics for team event types, and drops calendars and links", () => {
    expect(editorSections({ team: true, isNew: false, managed: false }).map((s) => s.key)).toEqual([
      "basics", "hosts", "duration", "limits", "locations", "questions", "advanced", "policies", "payments",
    ]);
    expect(editorSections({ team: true, isNew: false, managed: true })[1]?.key).toBe("assignment");
  });

  it("puts Payment after Policies on every editor, new or not, personal or team", () => {
    for (const opts of [{ team: false, isNew: true }, { team: false, isNew: false }, { team: true, isNew: true }, { team: true, isNew: false, managed: true }]) {
      const keys = editorSections(opts).map((s) => s.key);
      expect(keys[keys.indexOf("policies") + 1]).toBe("payments");
    }
    expect(editorSections({ team: false, isNew: false }).find((s) => s.key === "payments")?.label).toBe("Payment");
    const t = translator("de", "eventTypes");
    expect(editorSections({ team: true, isNew: false }, (key) => t(`sections.${key}`)).find((s) => s.key === "payments")?.label).toBe("Zahlung");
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
