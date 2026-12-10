import { afterEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import { assertSeatAvailable, entitlementsFor, NO_LIMITS, smsDailyCap } from "./entitlements";

describe("entitlements", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("has no limits on a server with one organization, without reading the database", async () => {
    vi.stubEnv("MULTI_TENANT", "");
    const db = new Proxy({}, { get: () => { throw new Error("no query expected"); } }) as unknown as Database;
    expect(await entitlementsFor(db, "default")).toEqual(NO_LIMITS);
    await expect(assertSeatAvailable(db, "default")).resolves.toBeUndefined();
  });

  it("caps SMS at the lower of the server's and the plan's limits", () => {
    expect(smsDailyCap(500, { smsDailyLimit: null })).toBe(500);
    expect(smsDailyCap(500, { smsDailyLimit: 20 })).toBe(20);
    expect(smsDailyCap(10, { smsDailyLimit: 20 })).toBe(10);
    expect(smsDailyCap(500, { smsDailyLimit: 0 })).toBe(0);
  });
});
