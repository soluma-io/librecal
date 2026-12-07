import { describe, expect, it } from "vitest";
import { NAMESPACES } from "@/lib/i18n/config";
import { SOURCE } from "@/lib/i18n/messages";
import { hasServerText, type ServerTextTable } from "@/lib/i18n/server-text";
import { collectServerText, expectNamespaceComplete } from "@/lib/i18n/testing";

/** Every namespace's `server` subtree: what `useServerText` can put in the page's language. */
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

describe("integrations messages", () => {
  it("is complete in en and de", () => expectNamespaceComplete("integrations"));

  it("catalogs every sentence the Integrations actions can answer with", () => {
    const table = catalog();
    const missing = ["features/webhooks/components/admin-actions.ts", "features/apps/server/actions.ts"].flatMap(
      (file) =>
        collectServerText(file)
          .filter(({ text }) => !hasServerText(table, text))
          .map(({ text, line }) => `${file}:${line} ${JSON.stringify(text)}`),
    );
    expect(missing).toEqual([]);
  });
});
