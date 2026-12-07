import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { NAMESPACES } from "./config";
import { SOURCE } from "./messages";
import { hasServerText, translateServerText, type ServerTextTable } from "./server-text";
import { collectServerText } from "./testing";

// Every sentence a server module can hand to the UI must be cataloged under some namespace's
// `server` subtree (or listed with its file in server-text-ignore.json). I18N-002.
const PATTERNS = ["features/**/schemas.ts", "features/**/responses.ts", "features/**/server/*.ts", "app/**/actions.ts", "lib/actions.ts"];

function files(): string[] {
  const out = new Set<string>();
  for (const pattern of PATTERNS) for (const file of globSync(pattern)) if (!file.endsWith(".test.ts")) out.add(file);
  return [...out].sort();
}

function catalog(): ServerTextTable {
  const table: ServerTextTable = { exact: {}, patterns: [] };
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (/\{[A-Za-z_]\w*\}/.test(value)) table.patterns.push({ source: value, target: value });
      else table.exact[value] = value;
    } else if (value && typeof value === "object") for (const v of Object.values(value)) walk(v);
  };
  for (const ns of NAMESPACES) walk((SOURCE.en[ns] as { server?: unknown }).server);
  return table;
}

describe("server text coverage", () => {
  it("finds the server modules", () => expect(files().length).toBeGreaterThan(20));

  it("catalogs every sentence in every server module", () => {
    const table = catalog();
    const missing: string[] = [];
    for (const file of files()) {
      for (const { text, line } of collectServerText(file)) {
        if (!hasServerText(table, text)) missing.push(`${file}:${line}  ${JSON.stringify(text)}`);
      }
    }
    expect(missing, `Not cataloged and not ignored:\n${missing.join("\n")}`).toEqual([]);
  });
});

// Zod's own messages, for the schemas that give none of their own: each shape must reach German.
describe("Zod default messages in German", () => {
  const first = (schema: z.ZodType, value: unknown) => {
    const result = schema.safeParse(value);
    if (result.success) throw new Error("expected a failure");
    return result.error.issues[0].message;
  };
  const cases: [string, z.ZodType, unknown][] = [
    ["string max", z.string().max(3), "abcdef"],
    ["string min", z.string().min(3), "a"],
    ["array max", z.array(z.string()).max(1), ["a", "b"]],
    ["array min", z.array(z.string()).min(2), ["a"]],
    ["number max", z.number().max(5), 9],
    ["number min", z.number().min(5), 1],
    ["email", z.string().email(), "nope"],
    ["url", z.string().url(), "nope"],
    ["enum", z.enum(["a", "b"]), "c"],
    ["type", z.string(), 5],
  ];
  it.each(cases)("%s", (_name, schema, value) => {
    const english = first(schema, value);
    const german = translateServerText(english, "de");
    expect(german, english).not.toBe(english);
  });
});
