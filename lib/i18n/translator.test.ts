import { describe, expect, it } from "vitest";
import { translator } from "./translator";

describe("translator", () => {
  it("renders German", () => {
    expect(translator("de", "common")("moreActionsFor", { name: "X" })).toBe("Weitere Aktionen für X");
  });
  it("renders English", () => {
    expect(translator("en", "common")("moreActionsFor", { name: "X" })).toBe("More actions for X");
  });
});
