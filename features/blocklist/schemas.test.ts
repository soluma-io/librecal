import { describe, expect, it } from "vitest";
import { addBlocklistSchema } from "./schemas";

describe("addBlocklistSchema (ADM-015)", () => {
  it("splits a paste into values and trims the reason", () => {
    expect(addBlocklistSchema.parse({ kind: "domain", values: "a.com\nb.com, c.com", reason: "  spam " })).toEqual({ kind: "domain", values: ["a.com", "b.com", "c.com"], reason: "spam" });
    expect(addBlocklistSchema.parse({ kind: "email", values: "x@y.com" }).reason).toBe("");
  });

  it("asks for at least one value and at most 100", () => {
    const empty = addBlocklistSchema.safeParse({ kind: "domain", values: " \n " });
    expect(empty.error?.issues[0]).toMatchObject({ path: ["values"], message: "Enter at least one email address or domain." });
    const many = addBlocklistSchema.safeParse({ kind: "domain", values: Array.from({ length: 101 }, (_, i) => `d${i}.com`).join("\n") });
    expect(many.error?.issues[0].message).toBe("Add at most 100 entries at a time.");
  });

  it("refuses an unknown kind", () => {
    expect(addBlocklistSchema.safeParse({ kind: "ip", values: "1.2.3.4" }).success).toBe(false);
  });
});
