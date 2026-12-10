import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as collection from "@/app/api/platform/v1/organizations/route";
import * as one from "@/app/api/platform/v1/organizations/[id]/route";
import * as usage from "@/app/api/platform/v1/organizations/[id]/usage/route";
import type { Database } from "@/db/client";
import { booking, eventType, instanceInvitation, organization, organizationDomain, organizationSettings, user } from "@/db/schema";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { acceptInstanceInvitation } from "@/features/admin-users/server/invitations";
import { PlatformError, updateOrganization } from "@/features/platform/server/organizations";
import { platformDeps } from "@/features/platform/server/runtime";
import { promoteIfNoAdmin } from "@/lib/auth/admin";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { renderEmail } from "@/lib/email/templates";
import { getProducer } from "@/lib/jobs/boss";
import { NO_OFFERS, type PlatformOffers } from "@/lib/tenant/offers";
import { type EmailJobPayload, openEmail, QUEUES } from "@/lib/jobs/queues";
import { authRequest, clearAuditLog, resetDatabase, testAuth, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, removeOtherOrganizations } from "./tenant-helpers";

/**
 * The platform API (ADR-0023, Stage 5): the hosted service's control plane creates, changes,
 * suspends and measures organizations over `/api/platform/v1`, with a bearer token, on a server
 * with MULTI_TENANT=true. The handlers are called directly; the database is real, and the jobs they
 * queue land in pg-boss's table.
 */

const TOKEN = "platform-token-platform-token-platform-0001";
const BASE = "meet.example.com";
const A = "acme";
const B = "beta";
const ADMIN_EMAIL = "owner@acme.example";
/** PLATFORM_BASE_DOMAIN alone, as before offers; or no base domain at all. */
const single = (domain: string | null): PlatformOffers => ({ ...NO_OFFERS, defaultBaseDomain: domain });
/** PLATFORM_BASE_DOMAINS=hosted=meetpad.test,soluma=meet.example.com, default hosted. */
const OFFERS: PlatformOffers = {
  domains: { hosted: "meetpad.test", soluma: BASE },
  defaultOffer: "hosted",
  defaultBaseDomain: "meetpad.test",
  senders: {},
};

const env = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/env", () => ({ getEnv: () => env.current }));
const holder = vi.hoisted(() => ({ owner: undefined as unknown }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getOwnerDb: () => holder.owner }));

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };

const call = (method: string, path: string, body?: unknown, token: string | null = TOKEN) =>
  new Request(`https://${BASE}/api/platform/v1/organizations${path}`, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });

const create = (body: Record<string, unknown>) => collection.POST(call("POST", "", body));
const createA = (extra: Record<string, unknown> = {}) => create({ slug: A, name: "Acme", firstAdminEmail: ADMIN_EMAIL, ...extra });
const patch = (id: string, body: unknown) => one.PATCH(call("PATCH", `/${id}`, body), params({ id }));
const usageOf = (id: string, query = "") => usage.GET(call("GET", `/${id}/usage${query}`), params({ id }));

/** The jobs of a queue, as stored (organizationId next to the payload). */
async function jobs(name: string): Promise<Record<string, unknown>[]> {
  const rows = (await owner.db.execute(sql`SELECT data FROM pgboss.job WHERE name = ${name} ORDER BY created_on`)).rows as { data: Record<string, unknown> }[];
  return rows.map((r) => r.data);
}

beforeAll(async () => {
  owner = testDatabase();
  holder.owner = owner.db;
  await createAppRole(owner.db);
  app = createTenantDatabase(appRoleUrl(owner.url), 2);
  // pg-boss's schema and queues, before the first test empties them.
  await getProducer(owner.url);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  const domains = (globalThis as { __meetpadDomains?: { pool: { end: () => Promise<void> } } }).__meetpadDomains;
  await domains?.pool.end();
  const producer = globalThis as { __meetpadBoss?: Promise<{ stop: (o: object) => Promise<void> }> };
  await (await producer.__meetpadBoss)?.stop({ graceful: false, close: true });
  producer.__meetpadBoss = undefined;
  await resetDatabase(owner.db);
  await clearAuditLog(owner.db);
  await removeOtherOrganizations(owner.db);
  await app.close();
  await owner.close();
});

beforeEach(async () => {
  vi.stubEnv("MULTI_TENANT", "true");
  vi.stubEnv("DATABASE_URL", appRoleUrl(owner.url));
  env.current = {
    APP_URL: `https://${BASE}`,
    DATABASE_URL: owner.url,
    AUTH_SECRET: "test-secret-test-secret-test-secret-00",
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    TRUSTED_PROXIES: ["127.0.0.1/32", "10.0.0.0/8"],
    oauth: { google: null, microsoft: null, zoom: null },
    SIGNUP_MODE: "open",
    OIDC_ONLY: false,
    oidc: null,
    PLATFORM_API_TOKEN: TOKEN,
    platform: single(BASE),
  };
  await resetDatabase(owner.db);
  await clearAuditLog(owner.db);
  await removeOtherOrganizations(owner.db);
  await owner.db.execute(sql`DELETE FROM pgboss.job WHERE name IN (${QUEUES.emailSend.name}, ${QUEUES.platformEvent.name})`);
});

describe("who may call it", () => {
  it("is not there without PLATFORM_API_TOKEN, or on a server with one organization", async () => {
    env.current.PLATFORM_API_TOKEN = undefined;
    expect((await collection.GET(call("GET", ""))).status).toBe(404);
    expect((await createA()).status).toBe(404);
    env.current.PLATFORM_API_TOKEN = TOKEN;
    vi.stubEnv("MULTI_TENANT", "false");
    const res = await collection.GET(call("GET", ""));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
    expect((await usageOf("default")).status).toBe(404);
    expect(await owner.db.$count(organization)).toBe(1);
  });

  it("refuses a wrong or missing token", async () => {
    expect((await collection.GET(call("GET", "", undefined, `${TOKEN}x`))).status).toBe(401);
    expect((await collection.GET(call("GET", "", undefined, "short"))).status).toBe(401);
    expect((await collection.GET(call("GET", "", undefined, null))).status).toBe(401);
    expect((await collection.POST(call("POST", "", { slug: A, name: "Acme", firstAdminEmail: ADMIN_EMAIL }, "nope"))).status).toBe(401);
    expect((await collection.GET(call("GET", ""))).status).toBe(200);
  });
});

describe("POST /organizations", () => {
  it("creates the organization, its host, invite-only sign-ups and its first admin's invitation", async () => {
    const res = await createA({ plan: "team", seatLimit: 5, smsDailyLimit: 100, customDomains: false });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const view = await res.json();
    expect(view).toMatchObject({
      id: A,
      slug: A,
      name: "Acme",
      status: "active",
      statusChangedAt: expect.any(String),
      plan: "team",
      seatLimit: 5,
      smsDailyLimit: 100,
      customDomains: false,
      primaryHost: `${A}.${BASE}`,
      hosts: [`${A}.${BASE}`],
    });

    const [row] = await owner.db.select().from(organization).where(eq(organization.id, A));
    expect(row).toMatchObject({ status: "active", plan: "team", seatLimit: 5, smsDailyLimit: 100, customDomains: false });
    expect(await owner.db.select().from(organizationDomain).where(eq(organizationDomain.organizationId, A))).toEqual([
      expect.objectContaining({ host: `${A}.${BASE}`, kind: "subdomain", isPrimary: true }),
    ]);
    const [settings] = await owner.db.select().from(organizationSettings).where(eq(organizationSettings.organizationId, A));
    expect(settings.signupMode).toBe("invite_only");
    const invitations = await owner.db.select().from(instanceInvitation).where(eq(instanceInvitation.organizationId, A));
    expect(invitations).toEqual([expect.objectContaining({ email: ADMIN_EMAIL, role: "admin", invitedBy: null, acceptedAt: null })]);

    // The invitation email is queued for the new organization, linking to its own host.
    const emails = await jobs(QUEUES.emailSend.name);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: ADMIN_EMAIL, organizationId: A, template: "instance-invitation" });
    const opened = openEmail(cipherFromEnv(env.current as never).forOrganization(A), emails[0] as EmailJobPayload);
    expect(opened.props).toMatchObject({ role: "admin", url: `https://${A}.${BASE}/login` });
    // No control plane listens: no event.
    expect(await jobs(QUEUES.platformEvent.name)).toEqual([]);
    // Nothing of it leaks into the default organization.
    expect(await owner.db.$count(instanceInvitation, eq(instanceInvitation.organizationId, "default"))).toBe(0);
  });

  it("tells the first admin the sign-in the new organization has, never `default`'s identity provider", async () => {
    // The server signs `default` in through its provider only (OIDC_* with OIDC_ONLY). The new
    // organization has no provider of its own, so its sign-in page offers the email link.
    env.current.OIDC_ONLY = true;
    env.current.oidc = { issuer: "https://id.example.com", clientId: "meetpad", clientSecret: "secret", name: "Server ID", scopes: ["openid", "email"] };
    expect((await createA()).status).toBe(201);
    const [email] = await jobs(QUEUES.emailSend.name);
    const opened = openEmail(cipherFromEnv(env.current as never).forOrganization(A), email as EmailJobPayload);
    expect(opened.props).not.toHaveProperty("signInWith");
    const rendered = await renderEmail(opened);
    expect(rendered.text).toContain("Email me a sign-in link");
    expect(rendered.text).not.toContain("Server ID");
  });

  it("tells the control plane when it listens (PLATFORM_EVENTS_URL)", async () => {
    env.current.PLATFORM_EVENTS_URL = "https://control.example.com/hooks/meetpad";
    expect((await createA()).status).toBe(201);
    const events = await jobs(QUEUES.platformEvent.name);
    expect(events).toEqual([expect.objectContaining({ type: "organization.created", organizationId: A })]);
    expect(events[0].data).toMatchObject({ slug: A, name: "Acme", primaryHost: `${A}.${BASE}` });
  });

  it("takes a host of the caller's choosing, and works without PLATFORM_BASE_DOMAIN then", async () => {
    env.current.platform = single(null);
    const res = await createA({ host: "Cal.Acme.Example" });
    expect(res.status).toBe(201);
    expect((await res.json()).primaryHost).toBe("cal.acme.example");
  });

  it("refuses a slug or a host that is taken (409)", async () => {
    expect((await createA()).status).toBe(201);
    const again = await createA();
    expect(again.status).toBe(409);
    expect((await create({ slug: B, name: "Beta", firstAdminEmail: "b@beta.example", host: `${A}.${BASE}` })).status).toBe(409);
    expect((await create({ slug: "default", name: "Default", firstAdminEmail: "d@example.com" })).status).toBe(409);
    expect(await owner.db.$count(organization, eq(organization.id, B))).toBe(0);
    expect(await jobs(QUEUES.emailSend.name)).toHaveLength(1);
  });

  it("refuses bad input (400) and creates nothing", async () => {
    env.current.platform = single(null);
    const noHost = await createA();
    expect(noHost.status).toBe(400);
    expect(await noHost.json()).toMatchObject({ code: "invalid" });
    env.current.platform = single(BASE);

    expect((await collection.POST(call("POST", "", "{not json"))).status).toBe(400);
    const bad = await create({ slug: A, name: "Acme", firstAdminEmail: ADMIN_EMAIL, seatLimit: -1, extra: true });
    expect(bad.status).toBe(400);
    const body = await bad.json();
    expect(body.error).toBe("Invalid body");
    expect(body.issues.join("\n")).toMatch(/seatLimit/);
    expect((await create({ slug: "Not A Slug", name: "Acme", firstAdminEmail: ADMIN_EMAIL })).status).toBe(400);
    expect((await create({ slug: A, name: "Acme", firstAdminEmail: "not-an-email" })).status).toBe(400);
    expect(await owner.db.$count(organization, eq(organization.id, A))).toBe(0);
    expect(await jobs(QUEUES.emailSend.name)).toEqual([]);
  });
});

describe("offers (0.34)", () => {
  beforeEach(() => {
    env.current.platform = OFFERS;
  });

  it("puts a new organization on its offer's base domain, the default offer without one", async () => {
    const hosted = await createA();
    expect(hosted.status).toBe(201);
    expect(await hosted.json()).toMatchObject({ offer: "hosted", baseDomain: "meetpad.test", primaryHost: `${A}.meetpad.test`, hosts: [`${A}.meetpad.test`] });
    const soluma = await create({ slug: B, name: "Beta", firstAdminEmail: "b@beta.example", offer: "soluma" });
    expect(soluma.status).toBe(201);
    expect(await soluma.json()).toMatchObject({ offer: "soluma", baseDomain: BASE, primaryHost: `${B}.${BASE}` });
    // Its invitation links to its own host.
    const emails = await jobs(QUEUES.emailSend.name);
    const opened = openEmail(cipherFromEnv(env.current as never).forOrganization(A), emails[0] as EmailJobPayload);
    expect(opened.props).toMatchObject({ url: `https://${A}.meetpad.test/login` });
    // A host given wins over the offer's base domain.
    const given = await create({ slug: "gamma", name: "Gamma", firstAdminEmail: "g@gamma.example", offer: "soluma", host: "book.gamma.example" });
    expect(await given.json()).toMatchObject({ offer: "soluma", primaryHost: "book.gamma.example" });
  });

  it("tells the control plane the offer", async () => {
    env.current.PLATFORM_EVENTS_URL = "https://control.example.com/hooks/meetpad";
    expect((await createA({ offer: "soluma" })).status).toBe(201);
    expect((await jobs(QUEUES.platformEvent.name))[0].data).toMatchObject({ offer: "soluma", primaryHost: `${A}.${BASE}` });
  });

  it("keeps one slug to one organization, whatever its base domain", async () => {
    expect((await createA({ offer: "hosted" })).status).toBe(201);
    const again = await createA({ offer: "soluma" });
    expect(again.status).toBe(409);
    expect(await owner.db.$count(organizationDomain, eq(organizationDomain.host, `${A}.${BASE}`))).toBe(0);
    // Nor may another slug take its address on another base domain by host.
    expect((await create({ slug: B, name: "Beta", firstAdminEmail: "b@beta.example", offer: "soluma", host: `${A}.meetpad.test` })).status).toBe(409);
  });

  it("refuses an offer the server doesn't have (400)", async () => {
    const res = await createA({ offer: "gold" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "invalid", error: "offer: one of hosted, soluma" });
    env.current.platform = single(BASE);
    expect((await createA({ offer: "hosted" })).status).toBe(400);
    expect(await owner.db.$count(organization, eq(organization.id, A))).toBe(0);
  });

  it("changes an organization's offer without moving its hosts; adding the new host is a step of its own", async () => {
    expect((await createA({ offer: "soluma" })).status).toBe(201);
    const moved = await patch(A, { offer: "hosted" });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ offer: "hosted", baseDomain: "meetpad.test", primaryHost: `${A}.${BASE}`, hosts: [`${A}.${BASE}`] });
    expect((await patch(A, { offer: "gold" })).status).toBe(400);
    // Null: the server's default offer.
    expect(await (await patch(A, { offer: null })).json()).toMatchObject({ offer: null, baseDomain: "meetpad.test" });
    const [row] = await owner.db.select({ offer: organization.offer }).from(organization).where(eq(organization.id, A));
    expect(row.offer).toBeNull();
  });

  it("shows existing organizations with no offer on the default offer's base domain", async () => {
    const res = await one.GET(call("GET", "/default"), params({ id: "default" }));
    expect(await res.json()).toMatchObject({ id: "default", offer: null, baseDomain: "meetpad.test" });
  });
});

describe("GET /organizations and /organizations/{id}", () => {
  it("lists them and reads one", async () => {
    await createA();
    const list = await (await collection.GET(call("GET", ""))).json();
    expect(list.organizations.map((o: { id: string }) => o.id)).toEqual(expect.arrayContaining(["default", A]));
    const res = await one.GET(call("GET", `/${A}`), params({ id: A }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: A, primaryHost: `${A}.${BASE}` });
    expect((await one.GET(call("GET", "/nobody"), params({ id: "nobody" }))).status).toBe(404);
    expect((await one.GET(call("GET", "/Bad_Id"), params({ id: "Bad_Id" }))).status).toBe(404);
  });
});

describe("PATCH /organizations/{id}", () => {
  it("changes the plan and limits, and clears one with null", async () => {
    const created = await (await createA({ seatLimit: 5 })).json();
    const res = await patch(A, { name: "Acme Inc", plan: "business", seatLimit: null, smsDailyLimit: 50, customDomains: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      name: "Acme Inc",
      plan: "business",
      seatLimit: null,
      smsDailyLimit: 50,
      customDomains: true,
      status: "active",
      statusChangedAt: created.statusChangedAt,
    });
    const [row] = await owner.db.select().from(organization).where(eq(organization.id, A));
    expect(row).toMatchObject({ name: "Acme Inc", seatLimit: null, smsDailyLimit: 50 });
  });

  it("suspends an organization and keeps its data; the control plane hears of it", async () => {
    env.current.PLATFORM_EVENTS_URL = "https://control.example.com/hooks/meetpad";
    await createA();
    await owner.db.insert(user).values({ id: "acme_ada", name: "Ada", email: "ada@acme.example", organizationId: A });

    const res = await patch(A, { status: "suspended" });
    expect(res.status).toBe(200);
    const view = await res.json();
    expect(view.status).toBe("suspended");
    expect(Date.parse(view.statusChangedAt)).not.toBeNaN();
    const [row] = await owner.db.select().from(organization).where(eq(organization.id, A));
    expect(row.status).toBe("suspended");
    expect(row.statusChangedAt).toBeInstanceOf(Date);
    // Nothing is deleted.
    expect(await owner.db.$count(user, eq(user.organizationId, A))).toBe(1);
    expect(await owner.db.$count(instanceInvitation, eq(instanceInvitation.organizationId, A))).toBe(1);
    expect(await owner.db.$count(organizationDomain, eq(organizationDomain.organizationId, A))).toBe(1);
    const events = (await jobs(QUEUES.platformEvent.name)).map((e) => e.type);
    expect(events).toEqual(["organization.created", "organization.suspended"]);

    // Active again: served again, and no second "suspended".
    expect(await (await patch(A, { status: "active" })).json()).toMatchObject({ status: "active" });
    expect((await jobs(QUEUES.platformEvent.name)).map((e) => e.type)).toEqual(["organization.created", "organization.suspended"]);
  });

  it("answers 404 for an unknown organization and 400 for an unknown field or status", async () => {
    await createA();
    expect((await patch("nobody", { name: "X" })).status).toBe(404);
    expect((await patch("Bad_Id", { name: "X" })).status).toBe(404);
    expect((await patch(A, { status: "deleted" })).status).toBe(400);
    expect((await patch(A, { slug: "other" })).status).toBe(400);
    expect((await patch(A, { seatLimit: 1.5 })).status).toBe(400);
  });
});

describe("updateOrganization's slug (cli update-organization --slug)", () => {
  it("changes the slug, validated as at creation; the id stays", async () => {
    await createA();
    const { view } = await updateOrganization(owner.db, A, { slug: " Acme-Inc " }, platformDeps());
    expect(view).toMatchObject({ id: A, slug: "acme-inc" });
    const [row] = await owner.db.select().from(organization).where(eq(organization.id, A));
    expect(row.slug).toBe("acme-inc");
  });

  it("refuses a slug that is malformed or another organization's", async () => {
    await createA();
    await create({ slug: B, name: "Beta", firstAdminEmail: "owner@beta.example" });
    for (const slug of ["a", "Bad_Slug", "x".repeat(64), ""]) {
      await expect(updateOrganization(owner.db, A, { slug }, platformDeps())).rejects.toMatchObject({ code: "invalid" });
    }
    const taken = updateOrganization(owner.db, A, { slug: B }, platformDeps());
    await expect(taken).rejects.toBeInstanceOf(PlatformError);
    await expect(taken).rejects.toMatchObject({ code: "conflict" });
    // Its own slug again is no conflict.
    expect((await updateOrganization(owner.db, A, { slug: A }, platformDeps())).view.slug).toBe(A);
    const [row] = await owner.db.select().from(organization).where(eq(organization.id, A));
    expect(row.slug).toBe(A);
  });
});

describe("GET /organizations/{id}/usage", () => {
  const inPeriod = new Date("2030-03-10T12:00:00Z");
  const before = new Date("2030-02-20T12:00:00Z");

  async function seed(org: string, prefix: string, bookings: Date[]) {
    await owner.db.insert(user).values([
      { id: `${prefix}_ada`, name: "Ada", email: `ada@${prefix}.example`, organizationId: org },
      { id: `${prefix}_bo`, name: "Bo", email: `bo@${prefix}.example`, organizationId: org },
      { id: `${prefix}_cy`, name: "Cy", email: `cy@${prefix}.example`, organizationId: org, disabledAt: before },
    ]);
    await owner.db.insert(eventType).values({ id: `${prefix}_et`, ownerUserId: `${prefix}_ada`, title: "Intro", slug: "intro", durationMinutes: 30, organizationId: org });
    for (const [i, createdAt] of bookings.entries()) {
      const id = `${prefix}_b${i}`;
      await owner.db.insert(booking).values({
        id,
        uid: id,
        manageTokenHash: `h-${id}`,
        icalUid: `${id}@test`,
        eventTypeId: `${prefix}_et`,
        organizerId: `${prefix}_ada`,
        status: "accepted",
        title: id,
        startAt: inPeriod,
        endAt: new Date(inPeriod.getTime() + 30 * 60_000),
        timeZone: "UTC",
        createdAt,
        organizationId: org,
      });
    }
  }

  it("counts active seats and the bookings made in the period, for that organization only", async () => {
    await createA({ seatLimit: 10 });
    await create({ slug: B, name: "Beta", firstAdminEmail: "b@beta.example" });
    await seed(A, A, [inPeriod, inPeriod, before]);
    await seed(B, B, [inPeriod]);

    const res = await usageOf(A, "?from=2030-03-01T00:00:00Z&to=2030-04-01T00:00:00Z");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      organizationId: A,
      seats: { used: 2, limit: 10 },
      bookings: { from: "2030-03-01T00:00:00.000Z", to: "2030-04-01T00:00:00.000Z", created: 2 },
    });
  });

  it("defaults to this calendar month (UTC)", async () => {
    await createA();
    const body = await (await usageOf(A)).json();
    const now = new Date();
    expect(body.bookings.from).toBe(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString());
    expect(body.bookings.to).toBe(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString());
    expect(body.seats).toEqual({ used: 0, limit: null });
  });

  it("refuses a period that is backwards, too long, half given or not a date; 404 for an unknown organization", async () => {
    await createA();
    expect((await usageOf(A, "?from=2030-04-01&to=2030-03-01")).status).toBe(400);
    expect((await usageOf(A, "?from=2030-01-01&to=2031-01-03")).status).toBe(400);
    expect((await usageOf(A, "?from=2030-01-01")).status).toBe(400);
    expect((await usageOf(A, "?from=soon&to=later")).status).toBe(400);
    expect((await usageOf(A, "?from=2030-01-01&to=2031-01-01")).status).toBe(200);
    expect((await usageOf("nobody")).status).toBe(404);
  });
});

describe("the first admin (MULTI_TENANT=true)", () => {
  it("is the invited address: its account becomes admin, and no account becomes admin by arriving first", async () => {
    await createA();
    await owner.db.insert(user).values([
      { id: "acme_early", name: "Early", email: "early@acme.example", organizationId: A },
      { id: "acme_owner", name: "Owner", email: ADMIN_EMAIL, emailVerified: true, organizationId: A },
    ]);
    // The first account in the organization gets nothing for arriving first…
    expect(await runAsTenant(A, () => promoteIfNoAdmin(app.db, "acme_early"))).toBe(false);
    // …the invited address gets admin when it proves it owns the address.
    expect(await runAsTenant(A, () => acceptInstanceInvitation(app.db, { id: "acme_owner", email: ADMIN_EMAIL }, new Date()))).toBe("admin");
    const roles = Object.fromEntries((await owner.db.select({ id: user.id, role: user.role }).from(user).where(eq(user.organizationId, A))).map((r) => [r.id, r.role]));
    expect(roles).toEqual({ acme_early: "user", acme_owner: "admin" });
  });

  it("a public sign-up creates an account in the host's organization, never an organization", async () => {
    // An organization whose sign-ups are open (no settings row: the server's SIGNUP_MODE).
    await owner.db.insert(organization).values({ id: B, slug: B, name: "Beta" });
    const { auth } = testAuth(app.db, { signupMode: "open" });
    const organizations = await owner.db.$count(organization);
    const res = await runAsTenant(B, () => auth.handler(authRequest("/sign-up/email", { email: "first@beta.example", password: "correct horse battery staple", name: "First" })));
    expect(res.status).toBe(200);
    expect(await owner.db.$count(organization)).toBe(organizations);
    const [account] = await owner.db.select().from(user).where(eq(user.email, "first@beta.example"));
    expect(account).toMatchObject({ organizationId: B, role: "user" });
  });
});
