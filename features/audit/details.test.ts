import { describe, expect, it } from "vitest";
import { detailText } from "./details";

describe("detailText", () => {
  it("writes an event's data as short key=value pairs", () => {
    expect(detailText({ method: "password" })).toBe("method=password");
    expect(detailText({ from: "user", to: "admin", keys: ["appName", "theme"], viaApp: true })).toBe("from=user, to=admin, keys=appName+theme, viaApp=true");
    expect(detailText({ nested: { a: 1 }, none: null })).toBe('nested={"a":1}, none=null');
    expect(detailText({})).toBe("");
  });

  it("cuts long data", () => {
    expect(detailText({ reason: "x".repeat(500) })).toHaveLength(200);
  });
});
