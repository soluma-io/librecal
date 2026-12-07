import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app, appRequest, membership, team as teamTable, teamInvitation } from "@/db/schema";
import { type ApiResult } from "@/features/api/server/event-types";
import { createApiTeam, listApiTeams, patchApiMember } from "@/features/api/server/teams";
import type { TeamActor } from "@/features/teams/server/access";
import { createTeam } from "@/features/teams/server/service";
import { resetApiRates } from "@/lib/api/auth";
import { parseAppToken } from "@/lib/api/keys";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, type ApiAuth, manager, NOW, world } from "./team-fixtures";

/**
 * The team routes under the organization model: admins decide what a team is and who is in it,
 * managers run it, and an app acting for a person never carries that person's admin rights.
 */

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), CAPTCHA: "none", meetingServer: null }),
}));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => "job" }));

const teams = await import("@/app/api/v1/teams/route");
const team = await import("@/app/api/v1/teams/[id]/route");
const member = await import("@/app/api/v1/teams/[id]/memberships/[userId]/route");
const invitations = await import("@/app/api/v1/teams/[id]/invitations/route");
const teamBookings = await import("@/app/api/v1/teams/[id]/bookings/route");

const req = (key: ApiAuth, method: string, path: string, body?: unknown) =>
  new Request(`https://cal.test${path}`, { method, headers: { ...key, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const memberCtx = (id: string, userId: string) => ({ params: Promise.resolve({ id, userId }) }) as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper over an untyped envelope
const json = async (res: Response) => (await res.json()) as { data: any; error: { code: string; message: string } | null };
const codeOf = (result: ApiResult<unknown>) => (result.ok ? "ok" : result.code);

/** Every scope a team route could ask for. */
const ALL = ["teams:read", "teams:members:read", "schedules:write", "event_types:write", "bookings:write"];

let teamId = "";
/** ada: a server admin, signed in. */
let admin: TeamActor;

beforeEach(async () => {
  teamId = await world(db);
  // bob manages acme; cy and dee are members; ada (an admin) and eve are not in it.
  await manager(db, teamId, "bob");
  admin = await adminActor(db, "ada");
  resetApiRates();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/v1/teams", () => {
  it("a signed-in admin creates a team; an app acting for that admin gets 403 and creates nothing", async () => {
    expect(codeOf(await createApiTeam(db, admin, { name: "Beta", slug: "beta" }))).toBe("ok");
    const ada = await apiAuth(db, "ada", ALL);
    const res = await teams.POST(req(ada, "POST", "/api/v1/teams", { name: "Gamma", slug: "gamma" }));
    expect(res.status).toBe(403);
    expect((await json(res)).error).toMatchObject({ code: "forbidden", message: "Only administrators can create teams." });
    expect((await db.select().from(teamTable)).map((t) => t.slug).sort()).toEqual(["acme", "beta"]);
    // The refused write is still in the app's log.
    expect(await db.select({ method: appRequest.method, status: appRequest.status }).from(appRequest)).toEqual([{ method: "POST", status: 403 }]);
  });
});

describe("GET /api/v1/teams", () => {
  it("lists the teams the person manages: none for a member, every team for a signed-in admin", async () => {
    const other = await createTeam(db, "ada", { name: "Beta", slug: "beta", logoUrl: null, brandColor: null });
    await db.insert(membership).values({ teamId: other, userId: "bob", role: "member" });

    const list = async (id: string) => (await json(await teams.GET(req(await apiAuth(db, id, ALL), "GET", "/api/v1/teams")))).data as { slug: string; isManager: boolean }[];
    expect(await list("bob")).toEqual([expect.objectContaining({ slug: "acme", isManager: true })]);
    expect(await list("cy")).toEqual([]);
    // Through an app the admin is a person who manages nothing.
    expect(await list("ada")).toEqual([]);
    await manager(db, other, "ada");
    expect((await list("ada")).map((t) => t.slug)).toEqual(["beta"]);

    const signedIn = await listApiTeams(db, admin);
    expect(signedIn.map((t) => [t.slug, t.isManager])).toEqual([["acme", false], ["beta", true]]);
    expect(signedIn[0]).not.toHaveProperty("role");
  });
});

describe("team membership writes", () => {
  it("a signed-in admin makes cy a manager; an app acting for that admin gets 404 outside the team and 403 in it", async () => {
    const ada = await apiAuth(db, "ada", ALL);
    const patch = () => member.PATCH(req(ada, "PATCH", `/api/v1/teams/${teamId}/memberships/cy`, { isManager: true }), memberCtx(teamId, "cy"));
    expect((await patch()).status).toBe(404);
    await db.insert(membership).values({ teamId, userId: "ada", role: "member" });
    expect((await patch()).status).toBe(403);
    // Even as the team's manager the app may not change who manages it.
    await manager(db, teamId, "ada");
    expect((await patch()).status).toBe(403);
    const isManager = async (id: string) => (await db.select().from(membership).where(eq(membership.userId, id))).find((m) => m.teamId === teamId)?.isManager;
    expect(await isManager("cy")).toBe(false);

    expect(codeOf(await patchApiMember(db, admin, teamId, "cy", { isManager: true }))).toBe("ok");
    expect(await isManager("cy")).toBe(true);
  });

  it("answers an admin-only route with 403 before reading the body", async () => {
    const bob = await apiAuth(db, "bob", ALL);
    expect((await member.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}/memberships/cy`, { role: "admin" }), memberCtx(teamId, "cy"))).status).toBe(403);
    expect((await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "eve@example.com", role: "member" }), idCtx(teamId))).status).toBe(403);
    expect(await db.select().from(teamInvitation)).toHaveLength(0);
  });

  it("a manager's app may not delete the team or remove a member", async () => {
    const bob = await apiAuth(db, "bob", ALL);
    expect((await team.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(403);
    expect((await member.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/memberships/dee`), memberCtx(teamId, "dee"))).status).toBe(403);
    expect(await db.select().from(membership).where(eq(membership.teamId, teamId))).toHaveLength(3);
  });
});

describe("team bookings", () => {
  it("are the manager's to read; an app acting for an admin outside the team gets 404", async () => {
    expect((await teamBookings.GET(req(await apiAuth(db, "bob", ALL), "GET", `/api/v1/teams/${teamId}/bookings`), idCtx(teamId))).status).toBe(200);
    expect((await teamBookings.GET(req(await apiAuth(db, "ada", ALL), "GET", `/api/v1/teams/${teamId}/bookings`), idCtx(teamId))).status).toBe(404);
  });
});

describe("removed scopes", () => {
  it("an app installed with teams:write, webhooks:read or webhooks:write holds none of them", async () => {
    const key = await apiAuth(db, "bob", ["teams:write", "webhooks:read", "webhooks:write", "teams:read"]);
    const { appId } = parseAppToken(key.authorization.replace(/^Bearer /, ""))!;
    const [installed] = await db.select().from(app).where(eq(app.id, appId));
    expect(installed.scopes).toEqual(["teams:read"]);
  });
});
