import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, team as teamTable, teamInvitation } from "@/db/schema";
import type { ApiResult } from "@/features/api/server/event-types";
import {
  createApiInvitation,
  createApiTeam,
  deleteApiInvitation,
  deleteApiMember,
  deleteApiTeam,
  listApiInvitations,
  patchApiMember,
  patchApiTeam,
} from "@/features/api/server/teams";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import type { TeamActor } from "@/features/teams/server/access";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { updateTeam } from "@/features/teams/server/service";
import { resetApiRates } from "@/lib/api/auth";
import { createCipher } from "@/lib/crypto/encryption";
import type { Env } from "@/lib/env";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, type ApiAuth, booker, form, manager, MON, NOW, world } from "./team-fixtures";

/** Teams, memberships and invitations through the REST API (API-009). */

const { db, close } = testDatabase();
afterAll(close);

const queued = vi.hoisted(() => ({ jobs: [] as { key: string; payload: Record<string, unknown> }[] }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    APP_URL: "https://cal.test",
    AUTH_SECRET: "test-secret-test-secret-test-secret-00",
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    CAPTCHA: "none",
    JITSI_BASE_URL: "https://meet.jit.si",
    meetingServer: null,
  }),
}));
vi.mock("@/lib/jobs/enqueue", () => ({
  enqueue: async (key: string, payload: Record<string, unknown>) => {
    queued.jobs.push({ key, payload });
    return "job";
  },
}));

const teams = await import("@/app/api/v1/teams/route");
const team = await import("@/app/api/v1/teams/[id]/route");
const members = await import("@/app/api/v1/teams/[id]/memberships/route");
const member = await import("@/app/api/v1/teams/[id]/memberships/[userId]/route");
const invitations = await import("@/app/api/v1/teams/[id]/invitations/route");
const invitation = await import("@/app/api/v1/teams/[id]/invitations/[invitationId]/route");
const teamBookings = await import("@/app/api/v1/teams/[id]/bookings/route");

const req = (key: ApiAuth, method: string, path: string, body?: unknown) =>
  new Request(`https://cal.test${path}`, {
    method,
    headers: { ...key, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const memberCtx = (id: string, userId: string) => ({ params: Promise.resolve({ id, userId }) }) as never;
const inviteCtx = (id: string, invitationId: string) => ({ params: Promise.resolve({ id, invitationId }) }) as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper over an untyped envelope
const json = async (res: Response) => (await res.json()) as { data: any; error: { code: string; message: string; details?: { path: string }[] } | null };

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });
const TEAM_SCOPES = ["teams:read", "teams:members:read", "schedules:write"];

function data<T>(result: ApiResult<T>): T {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}
const codeOf = (result: ApiResult<unknown>) => (result.ok ? "ok" : result.code);

const deps = { cipher: createCipher({ current: Buffer.alloc(32, 7).toString("base64") }), env: { APP_URL: "https://cal.test" } as Env };

let teamId = "";
/** ada: a server admin who is not in the team, signed in. */
let admin: TeamActor;

beforeEach(async () => {
  teamId = await world(db);
  // bob manages acme; cy and dee are members; ada (an admin) and eve are not in it.
  await manager(db, teamId, "bob");
  admin = await adminActor(db, "ada");
  resetApiRates();
  queued.jobs.length = 0;
  // The removal reads the clock; bookings in the fixtures are in the future of NOW.
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("teams (API-009)", () => {
  it("lets a signed-in admin create a team, and refuses a slug that is taken", async () => {
    const created = data(await createApiTeam(db, admin, { name: "Beta", slug: "beta" }));
    expect(created).toMatchObject({ name: "Beta", slug: "beta", isPrivate: false, isManager: false });
    expect(created).not.toHaveProperty("role");
    expect(codeOf(await createApiTeam(db, admin, { name: "Again", slug: "beta" }))).toBe("conflict");
    expect(codeOf(await createApiTeam(db, admin, { name: "" }))).toBe("validation_failed");
    expect(codeOf(await createApiTeam(db, who("bob"), { name: "Gamma", slug: "gamma" }))).toBe("forbidden");
  });

  it("gives the manager the team with its limits to change, and its identity to admins", async () => {
    const bob = await apiAuth(db, "bob", TEAM_SCOPES);
    const read = await json(await team.GET(req(bob, "GET", `/api/v1/teams/${teamId}`), idCtx(teamId)));
    expect(read.data).toMatchObject({ id: teamId, name: "Acme", isManager: true });
    expect(read.data).not.toHaveProperty("role");

    const limited = await team.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}`, { bookingLimits: { week: 3 } }), idCtx(teamId));
    expect(limited.status).toBe(200);
    expect((await json(limited)).data).toMatchObject({ name: "Acme", bookingLimits: { week: 3 }, isManager: true });
    expect((await team.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}`, { name: "Acme Inc" }), idCtx(teamId))).status).toBe(403);
    expect((await team.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}`, { nope: 1 }), idCtx(teamId))).status).toBe(400);
    expect((await team.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(403);

    const cy = await apiAuth(db, "cy", TEAM_SCOPES);
    expect((await team.GET(req(cy, "GET", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(403);
    expect((await team.PATCH(req(cy, "PATCH", `/api/v1/teams/${teamId}`, { bookingLimits: { week: 1 } }), idCtx(teamId))).status).toBe(403);

    // The signed-in admin merges a patch into the stored team and deletes it.
    const patched = data(await patchApiTeam(db, admin, teamId, { name: "Acme Inc", isPrivate: true }));
    expect(patched).toMatchObject({ name: "Acme Inc", slug: "acme", isPrivate: true, bookingLimits: { week: 3 } });
    expect(data(await deleteApiTeam(db, admin, teamId, NOW))).toBeNull();
    expect((await team.GET(req(bob, "GET", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(404);
  });
});

describe("invitations (API-009)", () => {
  it("lets a signed-in admin invite eve, queues one email, refuses a role, and rate-limits the 31st", async () => {
    const sent = data(await createApiInvitation(db, deps, admin, teamId, { email: "Eve@Example.com" }, NOW));
    expect(sent).toMatchObject({ email: "eve@example.com", invitedBy: "ada" });
    expect(sent).not.toHaveProperty("role");
    expect(await db.select().from(teamInvitation).where(eq(teamInvitation.teamId, teamId))).toHaveLength(1);
    const emails = queued.jobs.filter((j) => j.key === "emailSend");
    expect(emails).toHaveLength(1);
    expect(emails[0].payload).toMatchObject({ to: "eve@example.com", template: "team-invitation" });

    expect(codeOf(await createApiInvitation(db, deps, admin, teamId, { email: "x@example.com", role: "member" }, NOW))).toBe("validation_failed");
    expect(codeOf(await createApiInvitation(db, deps, admin, teamId, { email: "bad" }, NOW))).toBe("validation_failed");
    expect(codeOf(await createApiInvitation(db, deps, admin, teamId, { email: "cy@example.com" }, NOW))).toBe("conflict");
    expect(codeOf(await createApiInvitation(db, deps, who("bob"), teamId, { email: "x@example.com" }, NOW))).toBe("forbidden");

    for (let n = 3; n <= 30; n++) expect(codeOf(await createApiInvitation(db, deps, admin, teamId, { email: `p${n}@example.com` }, NOW))).toBe("ok");
    expect(codeOf(await createApiInvitation(db, deps, admin, teamId, { email: "p31@example.com" }, NOW))).toBe("rate_limited");
  });

  it("lists pending invitations for a signed-in admin and cancels one; an app gets none of it", async () => {
    const sent = data(await createApiInvitation(db, deps, admin, teamId, { email: "eve@example.com" }, NOW));
    expect(data(await listApiInvitations(db, admin, teamId)).map((i) => i.id)).toEqual([sent.id]);

    const bob = await apiAuth(db, "bob", TEAM_SCOPES);
    expect((await invitations.GET(req(bob, "GET", `/api/v1/teams/${teamId}/invitations`), idCtx(teamId))).status).toBe(403);
    expect((await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "x@example.com" }), idCtx(teamId))).status).toBe(403);
    expect((await invitation.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/invitations/${sent.id}`), inviteCtx(teamId, sent.id))).status).toBe(403);
    expect(await db.select().from(teamInvitation)).toHaveLength(1);

    expect(data(await deleteApiInvitation(db, admin, teamId, sent.id))).toBeNull();
    expect(codeOf(await deleteApiInvitation(db, admin, teamId, sent.id))).toBe("not_found");
  });
});

describe("memberships (API-009)", () => {
  it("shows the manager every member with who manages, and a member nothing", async () => {
    await updateTeam(db, admin, teamId, { name: "Acme", slug: "acme", logoUrl: null, brandColor: null, isPrivate: true });
    const bob = await apiAuth(db, "bob", TEAM_SCOPES);
    const all = (await json(await members.GET(req(bob, "GET", `/api/v1/teams/${teamId}/memberships`), idCtx(teamId)))).data as { userId: string; isManager: boolean }[];
    expect(all.map((m) => [m.userId, m.isManager])).toEqual([["bob", true], ["cy", false], ["dee", false]]);
    expect(all[0]).not.toHaveProperty("role");
    const cy = await apiAuth(db, "cy", TEAM_SCOPES);
    expect((await members.GET(req(cy, "GET", `/api/v1/teams/${teamId}/memberships`), idCtx(teamId))).status).toBe(403);
  });

  it("lets a signed-in admin make cy a manager and unmake them; the body is { isManager }", async () => {
    expect(data(await patchApiMember(db, admin, teamId, "cy", { isManager: true }))).toEqual({ userId: "cy", name: "Cy", email: "cy@example.com", username: "cy", isManager: true });
    expect(data(await patchApiMember(db, admin, teamId, "cy", { isManager: false })).isManager).toBe(false);
    expect(codeOf(await patchApiMember(db, admin, teamId, "cy", { role: "admin" }))).toBe("validation_failed");
    expect(codeOf(await patchApiMember(db, admin, teamId, "nobody", { isManager: true }))).toBe("not_found");
    // A manager decides nothing about who manages, their own flag included.
    expect(codeOf(await patchApiMember(db, who("bob"), teamId, "cy", { isManager: true }))).toBe("forbidden");
    expect(codeOf(await patchApiMember(db, who("bob"), teamId, "bob", { isManager: false }))).toBe("forbidden");
  });

  async function deeBooking() {
    const et = await createTeamEventType(db, who("bob"), teamId, "round_robin", form());
    await setHosts(db, who("bob"), teamId, et, {
      hosts: [
        { userId: "dee", isFixed: false, weight: 100, priority: 4 },
        { userId: "cy", isFixed: false, weight: 100, priority: 2 },
      ],
      roundRobinWindowDays: 30,
    });
    const target = (await resolveBookingTarget(db, { team: "acme", slug: "intro" }))!;
    const created = await createBooking(db, { host: target.host, hosts: target.hosts, hostsLabel: target.displayName, eventType: target.eventType, start: MON("10:00"), durationMin: 30, booker: booker(), guests: [], now: NOW });
    expect(created.booking.organizerId).toBe("dee");
    return created.booking.id;
  }

  it("reassigns dee's future team bookings when a signed-in admin removes her, and queues the booking job", async () => {
    const id = await deeBooking();
    expect(data(await deleteApiMember(db, admin, teamId, "dee", "reassign", NOW))).toEqual({ cancelled: 0, reassigned: 1 });
    expect((await db.select().from(booking).where(eq(booking.id, id)))[0]).toMatchObject({ organizerId: "cy", status: "accepted" });
    expect(queued.jobs.filter((j) => j.key === "bookingProcess").map((j) => j.payload)).toMatchObject([{ bookingId: id, event: "reassigned", previousOrganizerId: "dee" }]);
  });

  it("cancels dee's future team bookings with futureBookings=cancel; the manager's app may not remove anyone", async () => {
    const id = await deeBooking();
    const bob = await apiAuth(db, "bob", TEAM_SCOPES);
    expect((await member.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/memberships/dee?futureBookings=cancel`), memberCtx(teamId, "dee"))).status).toBe(403);
    // Who may ask comes before what was asked.
    expect((await member.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/memberships/cy?futureBookings=maybe`), memberCtx(teamId, "cy"))).status).toBe(403);
    expect(codeOf(await deleteApiMember(db, admin, teamId, "cy", "maybe", NOW))).toBe("validation_failed");
    expect(queued.jobs).toEqual([]);

    expect(data(await deleteApiMember(db, admin, teamId, "dee", "cancel", NOW))).toEqual({ cancelled: 1, reassigned: 0 });
    expect((await db.select().from(booking).where(eq(booking.id, id)))[0].status).toBe("cancelled");
    expect(queued.jobs.filter((j) => j.key === "bookingProcess").map((j) => j.payload)).toMatchObject([{ bookingId: id, event: "cancelled" }]);
  });
});

describe("scopes and visibility (API-009)", () => {
  it("keeps teams:read to the team's bookings, for its manager", async () => {
    const key = await apiAuth(db, "bob", ["teams:read"]);
    expect((await teams.GET(req(key, "GET", "/api/v1/teams"))).status).toBe(403);
    expect((await members.GET(req(key, "GET", `/api/v1/teams/${teamId}/memberships`), idCtx(teamId))).status).toBe(403);
    expect((await invitations.GET(req(key, "GET", `/api/v1/teams/${teamId}/invitations`), idCtx(teamId))).status).toBe(403);
    expect((await team.PATCH(req(key, "PATCH", `/api/v1/teams/${teamId}`, { bookingLimits: {} }), idCtx(teamId))).status).toBe(403);
    expect((await teamBookings.GET(req(key, "GET", `/api/v1/teams/${teamId}/bookings`), idCtx(teamId))).status).toBe(200);
    expect((await teamBookings.GET(req(await apiAuth(db, "cy", ["teams:read"]), "GET", `/api/v1/teams/${teamId}/bookings`), idCtx(teamId))).status).toBe(403);
  });

  it("answers 404 for every team route when the person is not in the team", async () => {
    const eve = await apiAuth(db, "eve", TEAM_SCOPES);
    const base = `/api/v1/teams/${teamId}`;
    const answers = [
      await team.GET(req(eve, "GET", base), idCtx(teamId)),
      await team.PATCH(req(eve, "PATCH", base, { name: "X" }), idCtx(teamId)),
      await team.DELETE(req(eve, "DELETE", base), idCtx(teamId)),
      await members.GET(req(eve, "GET", `${base}/memberships`), idCtx(teamId)),
      await member.PATCH(req(eve, "PATCH", `${base}/memberships/cy`, { isManager: true }), memberCtx(teamId, "cy")),
      await member.DELETE(req(eve, "DELETE", `${base}/memberships/cy`), memberCtx(teamId, "cy")),
      await invitations.GET(req(eve, "GET", `${base}/invitations`), idCtx(teamId)),
      await invitations.POST(req(eve, "POST", `${base}/invitations`, { email: "x@example.com" }), idCtx(teamId)),
      await invitation.DELETE(req(eve, "DELETE", `${base}/invitations/zz`), inviteCtx(teamId, "zz")),
      await teamBookings.GET(req(eve, "GET", `${base}/bookings`), idCtx(teamId)),
    ];
    expect(answers.map((r) => r.status)).toEqual(Array(10).fill(404));
    expect((await json(await teams.GET(req(eve, "GET", "/api/v1/teams")))).data).toEqual([]);
    expect(await db.select().from(teamTable)).toHaveLength(1);
  });
});
