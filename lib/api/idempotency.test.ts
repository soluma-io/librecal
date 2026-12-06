import { describe, expect, it } from "vitest";
import { requestHash } from "./idempotency";

describe("requestHash", () => {
  it("ignores key order at every depth", () => {
    expect(requestHash({ b: 1, a: [{ y: 1, x: 2 }] })).toBe(requestHash({ a: [{ x: 2, y: 1 }], b: 1 }));
  });
  it("tells different bodies apart and is SHA-256 hex", () => {
    expect(requestHash({ a: 1 })).not.toBe(requestHash({ a: 2 }));
    expect(requestHash({ a: [1, 2] })).not.toBe(requestHash({ a: [2, 1] }));
    expect(requestHash({})).toMatch(/^[0-9a-f]{64}$/);
  });
});
