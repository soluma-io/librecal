import { readFileSync, globSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { assertValidDocument } from "@/lib/api/openapi";
import { GET } from "@/app/api/v1/openapi.json/route";
import { openApiDocument } from "./index";

vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test" }) }));

type Doc = {
  openapi: string;
  info: { version: string };
  servers: { url: string }[];
  paths: Record<string, Record<string, unknown>>;
};

const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;

/** Every handler under app/api/v1, as `METHOD /api/v1/path/{param}`. */
function routeOperations(): string[] {
  const operations: string[] = [];
  for (const file of globSync("app/api/v1/**/route.ts")) {
    const path =
      "/" +
      file
        .replace(/^app\//, "")
        .replace(/\/route\.ts$/, "")
        .replace(/\[([^\]]+)\]/g, "{$1}");
    const source = readFileSync(file, "utf8");
    for (const method of METHODS) {
      if (new RegExp(`export (?:async function|function|const) ${method}\\b`).test(source))
        operations.push(`${method} ${path}`);
    }
  }
  return operations.toSorted();
}

const documented = (doc: Doc) =>
  Object.entries(doc.paths)
    .flatMap(([path, ops]) => Object.keys(ops).map((method) => `${method.toUpperCase()} ${path}`))
    .toSorted();

describe("the OpenAPI document", () => {
  const doc = openApiDocument("https://cal.example.com") as Doc;

  it("is a valid OpenAPI 3.1 document for the package version", () => {
    expect(assertValidDocument(doc)).toEqual([]);
    expect(doc.openapi).toBe("3.1.0");
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(doc.info.version).toBe(pkg.version);
    expect(doc.servers).toEqual([{ url: "https://cal.example.com" }]);
  });

  it("documents every route under /api/v1, and nothing else", () => {
    const routes = routeOperations();
    expect(routes).toContain("GET /api/v1/openapi.json");
    expect(documented(doc)).toEqual(routes);
  });

  it("is served publicly at /api/v1/openapi.json for the organization's origin (APP_URL with one organization), cached for five minutes", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    const served = (await response.json()) as Doc;
    expect(served.servers).toEqual([{ url: "https://cal.test" }]);
    expect(served.paths["/api/v1/openapi.json"]?.get).toMatchObject({ security: [] });
  });
});
