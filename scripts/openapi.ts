/**
 * Writes the OpenAPI document (API-008) to docs/api/openapi.json.
 *
 *   npm run openapi             regenerate the file
 *   npm run openapi -- --check  exit 1 when the file is out of date
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openApiDocument } from "@/features/api/openapi";

const SERVER_URL = "https://cal.example.com";
const file = join(__dirname, "..", "docs", "api", "openapi.json");

const expected = `${JSON.stringify(openApiDocument(SERVER_URL), null, 2)}\n`;

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(file, "utf8");
  } catch {
    // A missing file is out of date too.
  }
  if (current !== expected) {
    console.error("docs/api/openapi.json is out of date. Run `npm run openapi` and commit the result.");
    process.exit(1);
  }
  console.log("docs/api/openapi.json is up to date.");
} else {
  writeFileSync(file, expected);
  console.log("Wrote docs/api/openapi.json.");
}
