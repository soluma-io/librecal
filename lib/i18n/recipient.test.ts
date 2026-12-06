import { describe, expect, it, vi } from "vitest";
import { recipientLocale } from "./recipient";

describe("recipientLocale", () => {
  it("returns the stored locale, looked up by the lower-cased address", async () => {
    const find = vi.fn().mockResolvedValue("de");
    expect(await recipientLocale(find, "A@X.test")).toBe("de");
    expect(find).toHaveBeenCalledWith("a@x.test");
  });

  it("returns null for an address without an account", async () => {
    expect(await recipientLocale(async () => null, "a@x")).toBeNull();
  });
});
