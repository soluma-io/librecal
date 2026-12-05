import { describe, expect, it } from "vitest";
import { toE164 } from "./e164";

describe("toE164", () => {
  it("strips separators and keeps the plus", () => {
    expect(toE164("+1 (415) 555-0100")).toBe("+14155550100");
    expect(toE164("+44.20.7946.0958")).toBe("+442079460958");
  });

  it("refuses anything else", () => {
    expect(toE164("0044 20")).toBeNull();
    expect(toE164("+0123")).toBeNull();
    expect(toE164("")).toBeNull();
    expect(toE164("4155550100")).toBeNull();
    expect(toE164("+1234567890123456")).toBeNull();
    expect(toE164("+1415abc0100")).toBeNull();
  });
});
