import { describe, expect, it } from "vitest";
import { changedKeys } from "./audit";

describe("changedKeys (ADM-010)", () => {
  it("names the keys whose values changed, comparing nested values by content", () => {
    expect(changedKeys({ name: "Acme", slug: "acme", limits: { day: 2 } }, { name: "Acme Inc", slug: "acme", limits: { day: 2 } })).toEqual(["name"]);
    expect(changedKeys({ limits: { day: 2 } }, { limits: { day: 3 } })).toEqual(["limits"]);
  });

  it("treats null and a missing value alike, and ignores keys left undefined", () => {
    expect(changedKeys({ logoUrl: null }, { logoUrl: null, brandColor: null, isPrivate: undefined })).toEqual([]);
    expect(changedKeys({}, { isPrivate: true })).toEqual(["isPrivate"]);
  });
});
