import { and, asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { account, apiIdempotency, appRequest, appUsage, auditEvent, membership, user } from "@/db/schema";
import { actorOf } from "@/features/api/server/route-kit";
import {
  APP_REQUEST_RETENTION_MS,
  getApp,
  installApp,
  listAppRequests,
  listApps,
  listAppsForPerson,
  listAppUsage,
  pruneAppRequests,
  recordAppRequest,
  revokeApp,
  rotateAppSecret,
  updateApp,
} from "@/features/apps/server/service";
import { requireTeam } from "@/features/teams/server/access";
import { type ApiCaller, authenticate, resetApiRates } from "@/lib/api/auth";
import { withIdempotency } from "@/lib/api/idempotency";
import { ok } from "@/lib/api/respond";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { newId } from "@/lib/ids";
import { testDatabase } from "./helpers";
import { adminActor, code, manager, NOW, world } from "./team-fixtures";

/** Apps an admin installs: their secrets, whom they act for, their audit, and that they never act as admin. */

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));

const me = await import("@/app/api/v1/me/route");
const limits = await import("@/app/api/v1/me/booking-limits/route");
const memberships = await import("@/app/api/v1/teams/[id]/memberships/[userId]/route");

let teamId: string;

const headers = (secret: string, actAs?: string) => ({ authorization: `Bearer ${secret}`, "content-type": "application/json", ...(actAs === undefined ? {} : { "meetpad-act-as": actAs }) });
const get = (path: string, secret: string, actAs?: string) => new Request(`https://cal.test${path}`, { headers: headers(secret, actAs) });
const send = (method: string, path: string, secret: string, actAs: string, body: unknown) =>
  new Request(`https://cal.test${path}`, { method, headers: headers(secret, actAs), body: JSON.stringify(body) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper over an untyped envelope
const json = async (res: Response) => (await res.json()) as { data: any; error: { code: string; reason?: string; message: string } | null };

async function install(scopes: string[] = ["profile:read", "schedules:read", "schedules:write", "teams:write"]) {
  return installApp(db, { name: "Soluma Mail", scopes, createdBy: "ada", now: NOW });
}

async function oidcAccount(userId: string, sub: string) {
  await db.insert(account).values({ id: newId(), userId, accountId: sub, providerId: OIDC_PROVIDER_ID });
}

beforeEach(async () => {
  teamId = await world(db);
  resetApiRates();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("acting for a person", () => {
  it("acts as the person an OIDC subject names", async () => {
    const { secret } = await install();
    await oidcAccount("cy", "sub-cy");
    const res = await me.GET(get("/api/v1/me", secret, "sub-cy"));
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ email: "cy@example.com", key: { name: "Soluma Mail" } });
  });

  it("acts as the person a verified email address names, in any case", async () => {
    const { secret } = await install();
    const res = await me.GET(get("/api/v1/me", secret, "Dee@Example.com"));
    expect(res.status).toBe(200);
    expect((await json(res)).data.email).toBe("dee@example.com");
  });

  it("still accepts the LibreCal-Act-As header of LibreCal 0.11 clients", async () => {
    const { secret } = await install();
    const res = await me.GET(new Request("https://cal.test/api/v1/me", { headers: { authorization: `Bearer ${secret}`, "LibreCal-Act-As": "dee@example.com" } }));
    expect(res.status).toBe(200);
    expect((await json(res)).data.email).toBe("dee@example.com");
  });

  it("gives the same 403 for an unverified address, an unknown person and a subject of two accounts", async () => {
    const { secret } = await install();
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, "dee"));
    await oidcAccount("cy", "shared-sub");
    await oidcAccount("eve", "shared-sub");
    const bodies = [];
    for (const who of ["dee@example.com", "nobody@example.com", "no-such-sub", "shared-sub"]) {
      const res = await me.GET(get("/api/v1/me", secret, who));
      expect(res.status, who).toBe(403);
      const { error } = await json(res);
      bodies.push(error);
    }
    expect(bodies[0]).toMatchObject({ code: "forbidden", reason: "not_in_app_audience" });
    for (const body of bodies) expect(body).toEqual(bodies[0]);
  });

  it("does not act for a disabled account", async () => {
    const { secret } = await install();
    await db.update(user).set({ disabledAt: new Date(NOW) }).where(eq(user.id, "cy"));
    const res = await me.GET(get("/api/v1/me", secret, "cy@example.com"));
    expect(res.status).toBe(403);
    expect((await json(res)).error).toMatchObject({ code: "forbidden", reason: "not_in_app_audience" });
  });

  it("asks for the person when the header is missing or empty", async () => {
    const { secret } = await install();
    for (const actAs of [undefined, "  "]) {
      const res = await me.GET(get("/api/v1/me", secret, actAs));
      expect(res.status).toBe(400);
      expect((await json(res)).error).toMatchObject({ code: "validation_failed", reason: "act_as_required" });
    }
  });

  it("refuses a missing, malformed or unknown secret with 401", async () => {
    const { secret } = await install();
    const missing = await me.GET(new Request("https://cal.test/api/v1/me", { headers: { "meetpad-act-as": "cy@example.com" } }));
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toBe('Bearer realm="meetpad"');
    expect((await me.GET(get("/api/v1/me", "oc_live_abcdefgh_" + "x".repeat(43), "cy@example.com"))).status).toBe(401);
    const forged = secret.slice(0, -4) + (secret.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect((await me.GET(get("/api/v1/me", forged, "cy@example.com"))).status).toBe(401);
  });

  it("checks the app's scopes", async () => {
    const { secret } = await install(["schedules:read"]);
    const res = await me.GET(get("/api/v1/me", secret, "cy@example.com"));
    expect(res.status).toBe(403);
    expect((await json(res)).error?.reason).toBeUndefined();
  });
});

describe("rotating and revoking", () => {
  it("stops a rotated secret at once and takes the new one", async () => {
    const { app, secret } = await install();
    const fresh = (await rotateAppSecret(db, app.id, NOW))!;
    expect(fresh).not.toBe(secret);
    expect((await me.GET(get("/api/v1/me", secret, "cy@example.com"))).status).toBe(401);
    expect((await me.GET(get("/api/v1/me", fresh, "cy@example.com"))).status).toBe(200);
    expect((await getApp(db, app.id))?.rotatedAt).toEqual(new Date(NOW));
  });

  it("stops a revoked app for good", async () => {
    const { app, secret } = await install();
    expect(await revokeApp(db, app.id, NOW)).toBe(true);
    expect(await revokeApp(db, app.id, NOW)).toBe(false);
    expect(await rotateAppSecret(db, app.id, NOW)).toBeNull();
    expect((await me.GET(get("/api/v1/me", secret, "cy@example.com"))).status).toBe(401);
    expect(await listApps(db)).toEqual([]);
    expect(await listAppsForPerson(db, "cy")).toEqual([]);
  });
});

describe("changing", () => {
  const changes = (appId: string) =>
    db
      .select()
      .from(auditEvent)
      .where(and(eq(auditEvent.action, "app.updated"), eq(auditEvent.targetId, appId)))
      .orderBy(asc(auditEvent.at), asc(auditEvent.id));

  it("widens and narrows what the app may do from its next request, with the same secret", async () => {
    const { app, secret } = await install(["schedules:read"]);
    expect((await me.GET(get("/api/v1/me", secret, "cy@example.com"))).status).toBe(403);

    expect(await updateApp(db, app.id, { name: "Planner", scopes: ["schedules:read", "profile:read"] })).toEqual(["name", "scopes"]);
    const res = await me.GET(get("/api/v1/me", secret, "cy@example.com"));
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ key: { name: "Planner", scopes: ["profile:read", "schedules:read"] } });
    expect(await getApp(db, app.id)).toMatchObject({ name: "Planner", scopes: ["profile:read", "schedules:read"], rotatedAt: null });

    expect(await updateApp(db, app.id, { scopes: ["schedules:read"] })).toEqual(["scopes"]);
    expect((await me.GET(get("/api/v1/me", secret, "cy@example.com"))).status).toBe(403);

    const rows = await changes(app.id);
    expect(rows.map((r) => r.data)).toEqual([
      {
        keys: ["name", "scopes"],
        scopes: { from: ["schedules:read"], to: ["profile:read", "schedules:read"] },
        name: { from: app.name, to: "Planner" },
      },
      { keys: ["scopes"], scopes: { from: ["profile:read", "schedules:read"], to: ["schedules:read"] } },
    ]);
    expect(rows.map((r) => r.targetLabel)).toEqual(["Planner", "Planner"]);
    expect(rows[0]).toMatchObject({ actorId: null, targetType: "app" });
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it("does nothing and records nothing when nothing changes", async () => {
    const { app } = await install(["profile:read", "schedules:read"]);
    expect(await updateApp(db, app.id, {})).toEqual([]);
    expect(await updateApp(db, app.id, { name: app.name, scopes: ["schedules:read", "profile:read", "nope"] })).toEqual([]);
    expect(await changes(app.id)).toEqual([]);
  });

  it("refuses a revoked or unknown app and an empty scope list, and records nothing", async () => {
    const { app } = await install();
    expect(await updateApp(db, app.id, { scopes: ["nope"] })).toBeNull();
    expect(await updateApp(db, app.id, { scopes: [] })).toBeNull();
    await revokeApp(db, app.id, NOW);
    expect(await updateApp(db, app.id, { name: "Planner" })).toBeNull();
    expect(await updateApp(db, newId(), { name: "Planner" })).toBeNull();
    expect(await getApp(db, app.id)).toMatchObject({ name: app.name, scopes: app.scopes });
    expect(await changes(app.id)).toEqual([]);
  });
});

describe("never admin", () => {
  it("treats an acted-for admin as the member they are", async () => {
    await adminActor(db, "cy");
    const { secret } = await install();
    const caller = (await authenticate(get("/api/v1/me", secret, "cy@example.com"), null, db, NOW)) as ApiCaller;
    expect(caller.user.role).toBe("admin");
    const actor = actorOf(caller);
    expect(actor).toEqual({ id: "cy", role: "admin", viaApp: true });
    expect(await code(requireTeam(db, actor, teamId, "admin"))).toBe("FORBIDDEN");
    expect(await code(requireTeam(db, actor, teamId, "manage"))).toBe("FORBIDDEN");
    // The same admin signed in passes both.
    expect(await code(requireTeam(db, { id: "cy", role: "admin" }, teamId, "admin"))).toBe("OK");
    await manager(db, teamId, "cy");
    expect(await code(requireTeam(db, actor, teamId, "manage"))).toBe("OK");
    expect(await code(requireTeam(db, actor, teamId, "admin"))).toBe("FORBIDDEN");
  });

  it("refuses a team membership write for an acted-for admin", async () => {
    await adminActor(db, "cy");
    const { secret } = await install();
    const ctx = { params: Promise.resolve({ id: teamId, userId: "dee" }) } as never;
    const res = await memberships.PATCH(send("PATCH", `/api/v1/teams/${teamId}/memberships/dee`, secret, "cy@example.com", { role: "admin" }), ctx);
    expect(res.status).toBe(403);
    const [row] = await db.select().from(membership).where(eq(membership.userId, "dee"));
    expect(row.isManager).toBe(false);
  });

  it("has no team rights outside the person's teams", async () => {
    const actor = await adminActor(db, "eve");
    const { secret } = await install();
    const caller = (await authenticate(get("/api/v1/me", secret, "eve@example.com"), null, db, NOW)) as ApiCaller;
    expect(await code(requireTeam(db, actorOf(caller), teamId, "admin"))).toBe("NOT_FOUND");
    expect(await code(requireTeam(db, actor, teamId, "admin"))).toBe("OK");
  });
});

describe("audit", () => {
  it("writes when the app last acted for a person at most once a minute", async () => {
    const { app, secret } = await install();
    const lastUsed = async () => (await db.select().from(appUsage).where(eq(appUsage.userId, "cy")))[0]?.lastUsedAt.getTime();
    const call = (now: number) => authenticate(get("/api/v1/me", secret, "cy@example.com"), null, db, now);
    await call(NOW);
    expect(await lastUsed()).toBe(NOW);
    await call(NOW + 30_000);
    await call(NOW + 59_000);
    expect(await lastUsed()).toBe(NOW);
    await call(NOW + 61_000);
    expect(await lastUsed()).toBe(NOW + 61_000);
    await authenticate(get("/api/v1/me", secret, "dee@example.com"), null, db, NOW + 62_000);
    expect((await listAppUsage(db, app.id)).map((u) => [u.userId, u.lastUsedAt.getTime()])).toEqual([
      ["dee", NOW + 62_000],
      ["cy", NOW + 61_000],
    ]);
    expect((await getApp(db, app.id))?.lastUsedAt?.getTime()).toBe(NOW + 62_000);
    expect(await listAppsForPerson(db, "cy")).toEqual([{ id: app.id, name: "Soluma Mail", scopes: app.scopes, lastUsedAt: new Date(NOW + 61_000) }]);
    expect(await listAppsForPerson(db, "eve")).toEqual([{ id: app.id, name: "Soluma Mail", scopes: app.scopes, lastUsedAt: null }]);
  });

  it("logs each write with person, method, path and status, and no reads", async () => {
    const { app, secret } = await install();
    expect((await limits.GET(get("/api/v1/me/booking-limits", secret, "cy@example.com"))).status).toBe(200);
    expect(await db.select().from(appRequest)).toEqual([]);
    expect((await limits.PUT(send("PUT", "/api/v1/me/booking-limits", secret, "cy@example.com", { bookingLimits: { week: 5 } }))).status).toBe(200);
    vi.setSystemTime(NOW + 1000);
    expect((await limits.PUT(send("PUT", "/api/v1/me/booking-limits", secret, "dee@example.com", { bookingLimits: { week: 0 } }))).status).toBe(400);
    const rows = await listAppRequests(db, app.id);
    expect(rows.map((r) => [r.name, r.method, r.path, r.status])).toEqual([
      ["Dee", "PUT", "/api/v1/me/booking-limits", 400],
      ["Cy", "PUT", "/api/v1/me/booking-limits", 200],
    ]);
    expect(rows.map((r) => r.at.getTime())).toEqual([NOW + 1000, NOW]);
  });

  it("lists the latest 100 writes and prunes those older than 90 days", async () => {
    const { app } = await install();
    for (let i = 0; i < 105; i++) await recordAppRequest(db, { appId: app.id, userId: "cy", method: "POST", path: "/api/v1/x", status: 201, now: NOW - i * 1000 });
    const old = NOW - APP_REQUEST_RETENTION_MS - 1000;
    await recordAppRequest(db, { appId: app.id, userId: "cy", method: "POST", path: "/api/v1/old", status: 201, now: old });
    const shown = await listAppRequests(db, app.id);
    expect(shown).toHaveLength(100);
    expect(shown[0].at.getTime()).toBe(NOW);
    expect(await pruneAppRequests(db, NOW)).toBe(1);
    expect((await db.select().from(appRequest)).some((r) => r.path === "/api/v1/old")).toBe(false);
  });
});

describe("limits and idempotency per app and person", () => {
  it("allows 120 requests a minute per app and person", async () => {
    const { secret } = await install();
    const call = (who: string, now = NOW) => authenticate(get("/api/v1/me", secret, who), null, db, now);
    for (let i = 0; i < 120; i++) expect(await call("cy@example.com")).not.toBeInstanceOf(Response);
    const over = (await call("cy@example.com")) as Response;
    expect(over.status).toBe(429);
    expect(over.headers.get("retry-after")).toBeTruthy();
    expect(await call("dee@example.com")).not.toBeInstanceOf(Response);
    const other = await install();
    expect(await authenticate(get("/api/v1/me", other.secret, "cy@example.com"), null, db, NOW)).not.toBeInstanceOf(Response);
    expect(await call("cy@example.com", NOW + 61_000)).not.toBeInstanceOf(Response);
  });

  it("keeps an Idempotency-Key apart for two apps acting for the same person", async () => {
    const first = await install();
    const second = await install();
    const as = async (secret: string) => (await authenticate(get("/api/v1/me", secret, "cy@example.com"), null, db, NOW)) as ApiCaller;
    const callers = [await as(first.secret), await as(second.secret)];
    let calls = 0;
    const run = async () => ok(undefined, { n: ++calls }, { status: 201 });
    const post = () => new Request("https://cal.test/api/v1/bookings", { method: "POST", headers: { "idempotency-key": "k1" }, body: "{}" });
    for (const caller of [...callers, ...callers]) await withIdempotency(db, post(), caller, {}, run, { required: true, now: NOW });
    expect(calls).toBe(2);
    const rows = await db.select().from(apiIdempotency);
    expect(new Set(rows.map((r) => r.appId))).toEqual(new Set([first.app.id, second.app.id]));
  });
});

describe("installing", () => {
  it("keeps the known scopes in canonical order and lists the app with its latest use", async () => {
    const { app, secret } = await installApp(db, { name: "Planner", scopes: ["bookings:read", "nope", "profile:read"], createdBy: "ada", now: NOW });
    expect(app.scopes).toEqual(["profile:read", "bookings:read"]);
    expect(secret.startsWith(`mp_app_${app.id}_`)).toBe(true);
    expect(await listApps(db)).toEqual([{ ...app, lastUsedAt: null }]);
  });

  it("still accepts a secret issued before 0.21 with the lc_app_ prefix", async () => {
    await adminActor(db, "cy");
    const { secret } = await install();
    const older = secret.replace(/^mp_app_/, "lc_app_");
    const caller = await authenticate(get("/api/v1/me", older, "cy@example.com"), null, db, NOW);
    expect(caller).not.toBeInstanceOf(Response);
    expect((caller as ApiCaller).user.id).toBe("cy");
    const wrong = await authenticate(get("/api/v1/me", secret.replace(/^mp_app_/, "xx_app_"), "cy@example.com"), null, db, NOW);
    expect((wrong as Response).status).toBe(401);
  });
});
