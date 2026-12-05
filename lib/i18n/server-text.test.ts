import { describe, expect, it } from "vitest";
import { NAMESPACES } from "./config";
import { SOURCE } from "./messages";
import { applyServerText, serverTextTable, translateServerText } from "./server-text";

describe("server text", () => {
  it("maps exact English to German", () => expect(translateServerText("Please fix the highlighted fields.", "de")).toBe("Bitte korrigieren Sie die markierten Felder."));
  it("passes unknown text through", () => expect(translateServerText("Something new", "de")).toBe("Something new"));
  it("is empty for English", () => expect(serverTextTable("en", ["common"])).toEqual({ exact: {}, patterns: [] }));
  it("only includes the picked namespaces", () => expect(Object.keys(serverTextTable("de", ["auth"]).exact)).not.toContain("Please fix the highlighted fields."));
  it("matches a pattern and re-inserts values", () => {
    const table = { exact: {}, patterns: [{ source: "Too big: expected string to have <={maximum} characters", target: "Zu groß: {maximum} Zeichen erlaubt" }] };
    expect(applyServerText(table, "Too big: expected string to have <=100 characters")).toBe("Zu groß: 100 Zeichen erlaubt");
  });
  it("escapes regex characters in patterns", () => {
    const table = { exact: {}, patterns: [{ source: "Use (at most) {n}.", target: "Höchstens {n}." }] };
    expect(applyServerText(table, "Use (at most) 3.")).toBe("Höchstens 3.");
    expect(applyServerText(table, "Use at most 3.")).toBe("Use at most 3.");
  });
  it("translates the cataloged Zod defaults", () => {
    expect(translateServerText("Too big: expected string to have <=100 characters", "de")).not.toContain("Too big");
  });
  it("uses only plain {name} arguments in server entries", () => {
    for (const ns of NAMESPACES) {
      const walk = (value: unknown, path: string) => {
        if (typeof value === "string") {
          expect(value.replace(/\{[A-Za-z_]\w*\}/g, ""), `${ns}.${path}`).not.toMatch(/[{}]/);
        } else if (value && typeof value === "object") {
          for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
        }
      };
      walk((SOURCE.en[ns] as { server?: unknown }).server, "server");
    }
  });
});
