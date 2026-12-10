import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import { ipRateLimit, organization, rateLimit } from "@/db/schema";
import { createTenantDatabase, organizationCacheKey, runAsTenant } from "@/db/tenant";
import { TtlCache } from "@/lib/ttl-cache";
import { resetDatabase, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, removeOtherOrganizations } from "./tenant-helpers";

/**
 * Stage 3 of ADR-0023: rate limits, caches and sealed values of two organizations stay apart. The
 * app connection is the app role under row-level security, as on a server with MULTI_TENANT=true.
 */

const A = "org_a";
const B = "org_b";
const IP = "203.0.113.44";

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => app.db }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ TRUSTED_PROXIES: [] }) }));

const { overAddressLimit, PUBLIC_LIMITS, SERVER_WIDE_FACTOR } = await import("@/lib/security/public-limits");
const { invalidatePublicContext } = await import("@/features/bookings/server/public-context");
const { invalidateHostDisplayCache } = await import("@/features/bookings/server/host-data");
const { cipherFromEnv } = await import("@/lib/crypto/encryption");

beforeAll(async () => {
  owner = testDatabase();
  await createAppRole(owner.db);
  app = createTenantDatabase(appRoleUrl(owner.url), 2);
});

afterAll(async () => {
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await app.close();
  await owner.close();
});

beforeEach(async () => {
  vi.stubEnv("MULTI_TENANT", "true");
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await owner.db.execute(sql`TRUNCATE "ip_rate_limit"`);
  for (const org of [A, B]) await owner.db.insert(organization).values({ id: org, name: org, slug: org });
  return () => vi.unstubAllEnvs();
});

describe("rate limits", () => {
  it("counts a client address per organization, and across organizations up to the server-wide allowance", async () => {
    const { max } = PUBLIC_LIMITS.book;
    const hit = (org: string) => runAsTenant(org, () => overAddressLimit("book", IP));
    for (let i = 0; i < max; i++) expect(await hit(A)).toBe(false);
    expect(await hit(A)).toBe(true);
    // B's own allowance is untouched by A's hits.
    expect(await hit(B)).toBe(false);
    // Each organization's counter lives in its own rows, under row-level security.
    const counted = await owner.db.select({ org: rateLimit.organizationId, key: rateLimit.key, count: rateLimit.count }).from(rateLimit);
    expect(counted.sort((x, y) => x.org.localeCompare(y.org))).toEqual([
      { org: A, key: `pub:book:${IP}`, count: max + 1 },
      { org: B, key: `pub:book:${IP}`, count: 1 },
    ]);
    expect(await runAsTenant(B, () => app.db.select().from(rateLimit))).toHaveLength(1);
  });

  it("stops one address spread over many organizations, and keeps only a hash of it server-wide", async () => {
    const { max } = PUBLIC_LIMITS.book;
    const orgs = Array.from({ length: SERVER_WIDE_FACTOR + 1 }, (_, i) => `org_spread_${i}`);
    for (const org of orgs) await owner.db.insert(organization).values({ id: org, name: org, slug: org });
    const results: boolean[] = [];
    for (const org of orgs) for (let i = 0; i < max; i++) results.push(await runAsTenant(org, () => overAddressLimit("book", IP)));
    // Every organization stayed within its own allowance; the server-wide one ran out.
    expect(results.slice(0, max * SERVER_WIDE_FACTOR).every((over) => !over)).toBe(true);
    expect(results.slice(max * SERVER_WIDE_FACTOR).every((over) => over)).toBe(true);
    const [row] = await owner.db.select().from(ipRateLimit);
    expect(row.count).toBe(max * (SERVER_WIDE_FACTOR + 1));
    expect(row.key).not.toContain(IP);
  });
});

describe("caches", () => {
  const caches = () => {
    const g = globalThis as Record<string, unknown>;
    return { publicContext: g.__meetpadPublicContextCache as TtlCache<unknown>, display: g.__meetpadHostDisplayCache as TtlCache<unknown> };
  };

  it("drops only the saving organization's cached booking pages and host data", async () => {
    const { publicContext, display } = caches();
    let loads = 0;
    const read = (cache: TtlCache<unknown>, org: string) =>
      runAsTenant(org, async () => cache.get(await organizationCacheKey("maya/30min"), async () => ++loads));
    for (const cache of [publicContext, display]) {
      const [a, b] = [await read(cache, A), await read(cache, B)];
      await runAsTenant(A, () => (cache === publicContext ? invalidatePublicContext() : invalidateHostDisplayCache()));
      // A loads afresh; B's entry is still the cached one.
      expect(await read(cache, A)).not.toBe(a);
      expect(await read(cache, B)).toBe(b);
    }
  });
});

describe("sealed values", () => {
  const env = { ENCRYPTION_KEY: Buffer.alloc(32, 5).toString("base64") };

  it("seals for the current organization: a value copied into another organization does not open there", async () => {
    const sealed = await runAsTenant(A, () => cipherFromEnv(env).encrypt("sk_test_a", "payment_settings:secret_key"));
    expect(await runAsTenant(A, () => cipherFromEnv(env).decrypt(sealed, "payment_settings:secret_key"))).toBe("sk_test_a");
    await expect(runAsTenant(B, () => cipherFromEnv(env).decrypt(sealed, "payment_settings:secret_key"))).rejects.toThrow();
  });

  it("refuses to seal with no organization on a server with several", () => {
    expect(() => cipherFromEnv(env).encrypt("x", "y")).toThrow(/needs an organization/);
  });
});
