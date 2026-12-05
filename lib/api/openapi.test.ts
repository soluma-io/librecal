import { describe, expect, it } from "vitest";
import { z } from "zod";
import { assertValidDocument, buildOpenApi, type OpenApiFragment } from "./openapi";

const info = { version: "1.2.3", serverUrl: "https://cal.test" };
const item = z.object({ id: z.string() });

type Node = { [key: string]: Node } & Node[] & { name?: string; in?: string; required?: boolean; find: (fn: (p: { name: string }) => boolean) => Node };
type Doc = { openapi: string; info: { version: string }; servers: { url: string }[]; paths: Record<string, Record<string, Node>> };
const build = (paths: OpenApiFragment["paths"]) => buildOpenApi([{ tag: "T", paths }], info) as Doc;

describe("buildOpenApi", () => {
  it("is OpenAPI 3.1.0 with the server and version", () => {
    const doc = build({ "/x": { get: { summary: "x", scope: null, response: item, errors: [] } } });
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.version).toBe("1.2.3");
    expect(doc.servers[0].url).toBe("https://cal.test");
    expect(assertValidDocument(doc)).toEqual([]);
  });

  it("wraps a list response with nextCursor and limit in meta", () => {
    const doc = build({ "/x": { get: { summary: "x", scope: "bookings:read", list: true, response: z.array(item), errors: ["unauthorized"] } } });
    const ok = doc.paths["/x"].get.responses["200"].content["application/json"].schema;
    expect(ok.properties.meta.properties.nextCursor).toBeDefined();
    expect(ok.properties.meta.properties.limit).toBeDefined();
    expect(doc.paths["/x"].get.security).toEqual([{ bearerAuth: [] }]);
    expect(doc.paths["/x"].get.description).toContain("bookings:read");
    expect(doc.paths["/x"].get.responses["401"]).toBeDefined();
  });

  it("makes the Idempotency-Key header required or optional", () => {
    const doc = build({
      "/a": { post: { summary: "a", scope: null, body: z.object({ n: z.number() }), response: item, idempotent: "required", errors: [] } },
      "/b": { post: { summary: "b", scope: null, response: item, idempotent: "optional", errors: [] } },
    });
    const header = (path: string) => doc.paths[path].post.parameters.find((p: { name: string }) => p.name === "Idempotency-Key");
    expect(header("/a").in).toBe("header");
    expect(header("/a").required).toBe(true);
    expect(header("/b").required).toBe(false);
  });

  it("reports a path parameter missing from params and a repeated operation id", () => {
    const missing = build({ "/x/{uid}": { get: { summary: "x", scope: null, response: item, errors: [] } } });
    expect(assertValidDocument(missing).join(" ")).toContain("uid");
    const fine = build({ "/x/{uid}": { get: { summary: "x", scope: null, params: z.object({ uid: z.string() }), response: item, errors: [] } } });
    expect(assertValidDocument(fine)).toEqual([]);
    const dup = buildOpenApi(
      [
        { tag: "T", paths: { "/x": { get: { summary: "same", scope: null, response: item, errors: [] } } } },
        { tag: "T", paths: { "/y": { get: { summary: "same", scope: null, response: item, errors: [] } } } },
      ],
      info,
    );
    expect(assertValidDocument(dup).join(" ")).toContain("duplicate");
  });
});
