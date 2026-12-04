import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** Colour pickers and placeholders where a hex is the value itself. Everything else uses tokens. */
const ALLOWED = new Set([
  "features/embed/components/embed-settings.tsx",
  "features/instance/components/email-form.tsx",
  "features/instance/components/theme-form.tsx",
  "features/teams/components/team-form.tsx",
  // TEMPORARY: the gradient strip on the current nav item; Task 92 removes it and this line.
  "features/dashboard/components/app-nav.tsx",
]);
const HEX = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-zA-Z])/;
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".tsx") ? [full] : [];
  });

it("no hex colour in components outside the allow-list (colours come from app/tokens.css)", () => {
  const offenders = ["app", "components", "features"]
    .flatMap((d) => walk(path.join(ROOT, d)))
    .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
    .filter((f) => !ALLOWED.has(f) && HEX.test(readFileSync(path.join(ROOT, f), "utf8")));
  expect(offenders).toEqual([]);
});
