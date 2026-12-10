import { describe, expect, it } from "vitest";
import { EmbedOriginsDirectory } from "./embed-origins";

describe("EmbedOriginsDirectory", () => {
  it("caches each organization's list and forgets one organization at a time", async () => {
    const stored: Record<string, string | null> = { acme: "https://a.example", acme2: null };
    let reads = 0;
    const directory = new EmbedOriginsDirectory(async (org) => {
      reads += 1;
      return stored[org] ?? null;
    });
    expect(await directory.storedFor("acme")).toBe("https://a.example");
    expect(await directory.storedFor("acme2")).toBeNull();
    stored.acme = "none";
    stored.acme2 = "https://b.example";
    expect(await directory.storedFor("acme")).toBe("https://a.example");
    expect(reads).toBe(2);
    // Forgetting "acme" never forgets "acme2", whose name starts the same.
    directory.forget("acme");
    expect(await directory.storedFor("acme")).toBe("none");
    expect(await directory.storedFor("acme2")).toBeNull();
    directory.forget();
    expect(await directory.storedFor("acme2")).toBe("https://b.example");
  });

  it("never caches a failed read", async () => {
    let fail = true;
    const directory = new EmbedOriginsDirectory(async () => {
      if (fail) throw new Error("down");
      return "https://a.example";
    });
    await expect(directory.storedFor("acme")).rejects.toThrow("down");
    fail = false;
    expect(await directory.storedFor("acme")).toBe("https://a.example");
  });
});
