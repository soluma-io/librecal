import { describe, expect, it } from "vitest";
import { fail, ok, readJson } from "./respond";

const req = (headers: Record<string, string> = {}, body?: string) => new Request("http://x.test/api/v1/me", { method: body === undefined ? "GET" : "POST", headers, body });

describe("API envelope (API-006)", () => {
  it("wraps data with a request id and no caching", async () => {
    const res = ok(req({ "x-request-id": "req-12345678" }), { a: 1 }, { meta: { nextCursor: null } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ data: { a: 1 }, error: null, meta: { nextCursor: null, requestId: "req-12345678" } });
  });

  it("maps error codes to statuses and never echoes a bad request id", async () => {
    const res = fail(req({ "x-request-id": "<script>" }), "not_found", "No such booking.");
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.data).toBeNull();
    expect(body.error).toEqual({ code: "not_found", message: "No such booking." });
    expect(body.meta.requestId).not.toBe("<script>");
    expect(fail(undefined, "rate_limited", "x").status).toBe(429);
    expect(fail(undefined, "not_configured", "x").status).toBe(501);
  });

  it("reads JSON bodies, treats an empty body as {} and refuses junk and oversized bodies", async () => {
    expect(await readJson(req({}, '{"title":"x"}'))).toEqual({ title: "x" });
    expect(await readJson(req({}, ""))).toEqual({});
    expect(await readJson(req({}, "{nope"))).toBeUndefined();
    expect(await readJson(req({}, JSON.stringify({ a: "x".repeat(20_000) })))).toBeUndefined();
  });
});
