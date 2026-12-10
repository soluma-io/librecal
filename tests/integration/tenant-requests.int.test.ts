import { eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db/client";
import { organization, organizationDomain, rateLimit, user } from "@/db/schema";
import { createTenantDatabase, currentOrganization, organizationCacheKey, runAsTenant } from "@/db/tenant";
import { installApp } from "@/features/apps/server/service";
import { getInstanceSettings, resetInstanceSettingsCache, updateInstanceSettings } from "@/features/instance/server/service";
import { authenticate, resetApiRates } from "@/lib/api/auth";
import { hitAccountLimit } from "@/lib/auth/lockout";
import { asJobOrganization, enqueueWith, JOB_ORGANIZATION, jobOrganization } from "@/lib/jobs/enqueue";
import { DomainDirectory, normalizeHost } from "@/lib/tenant/domains";
import { appRoleProblem } from "@/lib/tenant/role-check";
import { resetDatabase, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, removeOtherOrganizations } from "./tenant-helpers";

/**
 * Requests on several organizations' hosts (ADR-0023, Stage 2). Everything a request on host A
 * reaches, directly or through a job or a cache, stays inside organization A. The app connection
 * is the app role under row-level security, as on a server with MULTI_TENANT=true.
 */

const A = "org_a";
const B = "org_b";
const NOW = Date.UTC(2027, 0, 4, 9);

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };

async function seed(db: Database) {
  for (const org of [A, B]) {
    await db.insert(organization).values({ id: org, name: org.toUpperCase(), slug: org });
    // Accounts per organization: the same email and username in both.
    await db.insert(user).values({ id: `${org}_maya`, organizationId: org, name: `Maya ${org}`, email: "maya@example.com", username: "maya", emailVerified: true });
  }
  await db.insert(organizationDomain).values([
    { host: "a.meet.test", organizationId: A, isPrimary: true },
    { host: "a-alias.meet.test", organizationId: A },
    { host: "b.meet.test", organizationId: B, isPrimary: true },
    { host: "book.b.test", organizationId: B, kind: "custom" },
  ]);
}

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
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await seed(owner.db);
  resetInstanceSettingsCache();
  resetApiRates();
});

describe("host resolution", () => {
  // As in the server: a plain pool of the app role, before any organization is known.
  let pool: Pool;
  beforeAll(() => {
    pool = new Pool({ connectionString: appRoleUrl(owner.url), max: 1 });
  });
  afterAll(() => pool.end());
  const directory = () => new DomainDirectory((text, values) => pool.query(text, values));

  it("maps each host to its organization, and unknown or unverified hosts to none", async () => {
    const hosts = directory();
    expect(await hosts.organizationFor("a.meet.test")).toBe(A);
    expect(await hosts.organizationFor("a-alias.meet.test")).toBe(A);
    expect(await hosts.organizationFor("b.meet.test")).toBe(B);
    expect(await hosts.organizationFor("nobody.meet.test")).toBeNull();
    // A custom domain serves only once it is verified.
    expect(await hosts.organizationFor("book.b.test")).toBeNull();
    await owner.db.update(organizationDomain).set({ verifiedAt: new Date() }).where(eq(organizationDomain.host, "book.b.test"));
    expect(await directory().organizationFor("book.b.test")).toBe(B);
  });

  it("lists an organization's hosts with its primary one", async () => {
    expect(await directory().hostsFor(A)).toEqual({ primary: "a.meet.test", signIn: "a.meet.test", hosts: ["a.meet.test", "a-alias.meet.test"] });
  });

  it("reads hosts as the app role, which cannot change them", async () => {
    await expect(app.db.insert(organizationDomain).values({ host: "evil.meet.test", organizationId: B })).rejects.toThrow();
    await expect(app.db.update(organizationDomain).set({ organizationId: A }).where(eq(organizationDomain.host, "b.meet.test"))).rejects.toThrow();
  });

  it("normalizes the Host header", () => {
    expect(normalizeHost("A.Meet.Test:3000")).toBe("a.meet.test");
    expect(normalizeHost("a.meet.test.")).toBe("a.meet.test");
    expect(normalizeHost("[::1]:3000")).toBeNull();
    expect(normalizeHost("a.meet.test/evil")).toBeNull();
  });
});

describe("accounts per organization", () => {
  it("keeps the same email apart: each host sees only its own account", async () => {
    const seen = async (org: string) => runAsTenant(org, () => app.db.select({ id: user.id }).from(user).where(eq(user.email, "maya@example.com")));
    expect(await seen(A)).toEqual([{ id: `${A}_maya` }]);
    expect(await seen(B)).toEqual([{ id: `${B}_maya` }]);
  });

  it("still refuses the same email twice in one organization", async () => {
    await expect(
      runAsTenant(A, () => app.db.insert(user).values({ id: "dup", name: "Dup", email: "MAYA@example.com", emailVerified: true })),
    ).rejects.toThrow();
  });

  it("counts sign-in limits per organization", async () => {
    const hit = (org: string) => runAsTenant(org, () => hitAccountLimit(app.db, { key: "sign-in:maya@example.com", windowMs: 60_000, max: 1 }));
    expect(await hit(A)).toBe(false);
    expect(await hit(A)).toBe(true);
    // B's Maya is not limited by A's attempts.
    expect(await hit(B)).toBe(false);
    const rows = await owner.db.select({ org: rateLimit.organizationId, count: rateLimit.count }).from(rateLimit).orderBy(rateLimit.organizationId);
    expect(rows).toEqual([
      { org: A, count: 2 },
      { org: B, count: 1 },
    ]);
  });
});

describe("jobs", () => {
  function fakeBoss() {
    const sent: { name: string; data: Record<string, unknown> }[] = [];
    const boss = { send: async (name: string, data: Record<string, unknown>) => (sent.push({ name, data }), "job-id") } as unknown as PgBoss;
    return { boss, sent };
  }
  const previous = process.env.MULTI_TENANT;
  afterEach(() => {
    if (previous === undefined) delete process.env.MULTI_TENANT;
    else process.env.MULTI_TENANT = previous;
  });

  it("carries the organization of the request that queued it", async () => {
    const { boss, sent } = fakeBoss();
    await runAsTenant(B, () => enqueueWith(boss, "delegationProvision", { userId: `${B}_maya` }));
    expect(sent[0].data).toEqual({ userId: `${B}_maya`, [JOB_ORGANIZATION]: B });
  });

  it("refuses to queue without an organization on a server with several", async () => {
    process.env.MULTI_TENANT = "true";
    const { boss, sent } = fakeBoss();
    await expect(enqueueWith(boss, "delegationProvision", { userId: "x" })).rejects.toThrow();
    expect(sent).toEqual([]);
  });

  it("runs the job as its organization, which sees none of the other's rows", async () => {
    const seen: { org: string | undefined; users: string[] }[] = [];
    const handler = asJobOrganization(async () => {
      const rows = await app.db.select({ id: user.id }).from(user);
      seen.push({ org: await currentOrganization(), users: rows.map((r) => r.id) });
    });
    await handler([{ data: { userId: "x", [JOB_ORGANIZATION]: A } }]);
    await handler([{ data: { userId: "x", [JOB_ORGANIZATION]: B } }]);
    expect(seen).toEqual([
      { org: A, users: [`${A}_maya`] },
      { org: B, users: [`${B}_maya`] },
    ]);
    // A job from host A cannot write into B: a forged id of B's row is simply not there.
    const updated = await asJobOrganization(async () => app.db.update(user).set({ name: "Hacked" }).where(eq(user.id, `${B}_maya`)).returning({ id: user.id }))([
      { data: { [JOB_ORGANIZATION]: A } },
    ]);
    expect(updated).toEqual([]);
  });

  it("treats a job queued before organizations existed as the default organization's", () => {
    expect(jobOrganization({ data: { bookingId: "b1" } })).toBe("default");
    expect(jobOrganization({ data: { bookingId: "b1", [JOB_ORGANIZATION]: B } })).toBe(B);
  });

  it("refuses a batch that mixes organizations", async () => {
    const handler = asJobOrganization(async () => undefined);
    await expect(handler([{ data: { [JOB_ORGANIZATION]: A } }, { data: { [JOB_ORGANIZATION]: B } }])).rejects.toThrow(/mixes organizations/);
  });
});

describe("caches", () => {
  it("keys cached values by organization", async () => {
    expect(await runAsTenant(A, () => organizationCacheKey("maya/intro"))).not.toBe(await runAsTenant(B, () => organizationCacheKey("maya/intro")));
  });

  it("never serves one organization's cached settings to another", async () => {
    await runAsTenant(A, () => updateInstanceSettings(app.db, { appName: "Acme Meetings" }, `${A}_maya`));
    const brand = async (org: string) => (await runAsTenant(org, () => getInstanceSettings(app.db))).appName;
    expect(await brand(A)).toBe("Acme Meetings");
    expect(await brand(B)).not.toBe("Acme Meetings");
    // Both are cached now; each still gets its own.
    expect(await brand(A)).toBe("Acme Meetings");
    expect(await brand(B)).not.toBe("Acme Meetings");
  });
});

describe("API apps", () => {
  it("answers 401 to an app secret of organization A on organization B's host", async () => {
    const { secret } = await runAsTenant(A, () => installApp(app.db, { name: "Mailer", scopes: ["profile:read"], createdBy: `${A}_maya`, now: NOW }));
    const request = () => new Request("https://meet.test/api/v1/me", { headers: { authorization: `Bearer ${secret}`, "meetpad-act-as": "maya@example.com" } });
    const onB = await runAsTenant(B, () => authenticate(request(), null, app.db, NOW));
    expect(onB).toBeInstanceOf(Response);
    expect((onB as Response).status).toBe(401);
    const onA = await runAsTenant(A, () => authenticate(request(), null, app.db, NOW));
    expect(onA).not.toBeInstanceOf(Response);
    expect((onA as { user: { id: string } }).user.id).toBe(`${A}_maya`);
  });
});

describe("the app role check", () => {
  it("refuses the owner and accepts the app role", async () => {
    const ownerPool = new Pool({ connectionString: owner.url, max: 1 });
    const appPool = new Pool({ connectionString: appRoleUrl(owner.url), max: 1 });
    try {
      expect(await appRoleProblem(ownerPool)).toMatch(/superuser|owns/);
      expect(await appRoleProblem(appPool)).toBeNull();
    } finally {
      await ownerPool.end();
      await appPool.end();
    }
  });
});
