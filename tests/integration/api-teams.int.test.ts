import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, teamInvitation } from "@/db/schema";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { updateTeam } from "@/features/teams/server/service";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { apiAuth, type ApiAuth, booker, form, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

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
const json = async (res: Response) => (await res.json()) as { data: any; error: { code: string; details?: { path: string }[] } | null };

let teamId = "";
beforeEach(async () => {
  teamId = await world(db);
  resetApiRates();
  queued.jobs.length = 0;
  // The removal reads the clock; bookings in the fixtures are in the future of NOW.
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("teams (API-009)", () => {
  it("lets ada create a team as its owner, and refuses a slug that is taken", async () => {
    const key = await apiAuth(db, "ada", ["teams:members:read", "teams:write"]);
    const created = await teams.POST(req(key, "POST", "/api/v1/teams", { name: "Beta", slug: "beta" }));
    expect(created.status).toBe(201);
    const { data } = await json(created);
    expect(data).toMatchObject({ name: "Beta", slug: "beta", role: "owner", isPrivate: false });
    expect((await teams.POST(req(key, "POST", "/api/v1/teams", { name: "Again", slug: "beta" }))).status).toBe(409);
    expect((await teams.POST(req(key, "POST", "/api/v1/teams", { name: "" }))).status).toBe(400);
    const list = (await json(await teams.GET(req(key, "GET", "/api/v1/teams")))).data as { slug: string }[];
    expect(list.map((t) => t.slug).sort()).toEqual(["acme", "beta"]);
  });

  it("merges a patch into the stored team, keeps its other fields, and leaves deletion to owners", async () => {
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    const patched = await json(await team.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}`, { name: "Acme Inc", isPrivate: true }), idCtx(teamId)));
    expect(patched.data).toMatchObject({ name: "Acme Inc", slug: "acme", isPrivate: true, role: "admin" });
    expect((await team.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}`, { nope: 1 }), idCtx(teamId))).status).toBe(400);
    expect((await team.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(403);
    const cy = await apiAuth(db, "cy", ["teams:members:read", "teams:write"]);
    expect((await team.PATCH(req(cy, "PATCH", `/api/v1/teams/${teamId}`, { name: "X" }), idCtx(teamId))).status).toBe(403);
    expect((await json(await team.GET(req(cy, "GET", `/api/v1/teams/${teamId}`), idCtx(teamId)))).data.role).toBe("member");
    const ada = await apiAuth(db, "ada", ["teams:members:read", "teams:write"]);
    expect((await team.DELETE(req(ada, "DELETE", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(200);
    expect((await team.GET(req(ada, "GET", `/api/v1/teams/${teamId}`), idCtx(teamId))).status).toBe(404);
  });
});

describe("invitations (API-009)", () => {
  it("lets admin bob invite eve, queues one email, refuses member cy, and rate-limits the 31st", async () => {
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    const sent = await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "Eve@Example.com", role: "member" }), idCtx(teamId));
    expect(sent.status).toBe(201);
    const { data } = await json(sent);
    expect(data).toMatchObject({ email: "eve@example.com", role: "member" });
    expect(await db.select().from(teamInvitation).where(eq(teamInvitation.teamId, teamId))).toHaveLength(1);
    const emails = queued.jobs.filter((j) => j.key === "emailSend");
    expect(emails).toHaveLength(1);
    expect(emails[0].payload).toMatchObject({ to: "eve@example.com", template: "team-invitation" });

    const cy = await apiAuth(db, "cy", ["teams:members:read", "teams:write"]);
    expect((await invitations.POST(req(cy, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "x@example.com", role: "member" }), idCtx(teamId))).status).toBe(403);
    expect((await invitations.GET(req(cy, "GET", `/api/v1/teams/${teamId}/invitations`), idCtx(teamId))).status).toBe(403);
    expect((await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "bad", role: "member" }), idCtx(teamId))).status).toBe(400);
    expect((await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "cy@example.com", role: "member" }), idCtx(teamId))).status).toBe(409);

    for (let n = 3; n <= 30; n++) {
      expect((await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: `p${n}@example.com`, role: "member" }), idCtx(teamId))).status).toBe(201);
    }
    expect((await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "p31@example.com", role: "member" }), idCtx(teamId))).status).toBe(429);
  });

  it("lists pending invitations for admins and cancels one", async () => {
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    const { data } = await json(await invitations.POST(req(bob, "POST", `/api/v1/teams/${teamId}/invitations`, { email: "eve@example.com", role: "admin" }), idCtx(teamId)));
    const list = (await json(await invitations.GET(req(bob, "GET", `/api/v1/teams/${teamId}/invitations`), idCtx(teamId)))).data as { id: string }[];
    expect(list.map((i) => i.id)).toEqual([data.id]);
    expect((await invitation.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/invitations/${data.id}`), inviteCtx(teamId, data.id))).status).toBe(200);
    expect((await invitation.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/invitations/${data.id}`), inviteCtx(teamId, data.id))).status).toBe(404);
  });
});

describe("memberships (API-009)", () => {
  it("lets bob promote cy, stops cy demoting the owner, and refuses to remove the last owner", async () => {
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    const promoted = await member.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}/memberships/cy`, { role: "admin" }), memberCtx(teamId, "cy"));
    expect(promoted.status).toBe(200);
    expect((await json(promoted)).data).toMatchObject({ userId: "cy", role: "admin" });
    const cy = await apiAuth(db, "cy", ["teams:members:read", "teams:write"]);
    expect((await member.PATCH(req(cy, "PATCH", `/api/v1/teams/${teamId}/memberships/ada`, { role: "member" }), memberCtx(teamId, "ada"))).status).toBe(403);
    expect((await member.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}/memberships/cy`, { role: "boss" }), memberCtx(teamId, "cy"))).status).toBe(400);
    expect((await member.PATCH(req(bob, "PATCH", `/api/v1/teams/${teamId}/memberships/nobody`, { role: "member" }), memberCtx(teamId, "nobody"))).status).toBe(404);
    const ada = await apiAuth(db, "ada", ["teams:members:read", "teams:write"]);
    expect((await member.DELETE(req(ada, "DELETE", `/api/v1/teams/${teamId}/memberships/ada`), memberCtx(teamId, "ada"))).status).toBe(409);
  });

  async function deeBooking() {
    const et = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
    await setHosts(db, who("ada"), teamId, et, {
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

  it("reassigns dee's future team bookings when she is removed, and queues the booking job", async () => {
    const id = await deeBooking();
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    expect((await member.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/memberships/dee`), memberCtx(teamId, "dee"))).status).toBe(200);
    expect((await db.select().from(booking).where(eq(booking.id, id)))[0]).toMatchObject({ organizerId: "cy", status: "accepted" });
    expect(queued.jobs.filter((j) => j.key === "bookingProcess").map((j) => j.payload)).toMatchObject([{ bookingId: id, event: "reassigned", previousOrganizerId: "dee" }]);
  });

  it("cancels dee's future team bookings with futureBookings=cancel", async () => {
    const id = await deeBooking();
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    const res = await member.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/memberships/dee?futureBookings=cancel`), memberCtx(teamId, "dee"));
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ cancelled: 1, reassigned: 0 });
    expect((await db.select().from(booking).where(eq(booking.id, id)))[0].status).toBe("cancelled");
    expect(queued.jobs.filter((j) => j.key === "bookingProcess").map((j) => j.payload)).toMatchObject([{ bookingId: id, event: "cancelled" }]);
    expect((await member.DELETE(req(bob, "DELETE", `/api/v1/teams/${teamId}/memberships/cy?futureBookings=maybe`), memberCtx(teamId, "cy"))).status).toBe(400);
  });

  it("shows a member of a private team only themselves, and an admin everyone", async () => {
    await updateTeam(db, who("ada"), teamId, {
      name: "Acme",
      slug: "acme",
      logoUrl: null,
      brandColor: null,
      isPrivate: true,
    });
    const cy = await apiAuth(db, "cy", ["teams:members:read", "teams:write"]);
    const own = (await json(await members.GET(req(cy, "GET", `/api/v1/teams/${teamId}/memberships`), idCtx(teamId)))).data as { userId: string }[];
    expect(own.map((m) => m.userId)).toEqual(["cy"]);
    const bob = await apiAuth(db, "bob", ["teams:members:read", "teams:write"]);
    const all = (await json(await members.GET(req(bob, "GET", `/api/v1/teams/${teamId}/memberships`), idCtx(teamId)))).data as { userId: string }[];
    expect(all.map((m) => m.userId).sort()).toEqual(["ada", "bob", "cy", "dee"]);
  });
});

describe("scopes and visibility (API-009)", () => {
  it("keeps teams:read to the team's bookings", async () => {
    const key = await apiAuth(db, "bob", ["teams:read"]);
    expect((await teams.GET(req(key, "GET", "/api/v1/teams"))).status).toBe(403);
    expect((await members.GET(req(key, "GET", `/api/v1/teams/${teamId}/memberships`), idCtx(teamId))).status).toBe(403);
    expect((await invitations.GET(req(key, "GET", `/api/v1/teams/${teamId}/invitations`), idCtx(teamId))).status).toBe(403);
    expect((await teamBookings.GET(req(key, "GET", `/api/v1/teams/${teamId}/bookings`), idCtx(teamId))).status).toBe(200);
    const reader = await apiAuth(db, "bob", ["teams:members:read"]);
    expect((await teams.POST(req(reader, "POST", "/api/v1/teams", { name: "B", slug: "b" }))).status).toBe(403);
  });

  it("answers 404 for every team route when the caller is not a member", async () => {
    const eve = await apiAuth(db, "eve", ["teams:members:read", "teams:write"]);
    const base = `/api/v1/teams/${teamId}`;
    const answers = [
      await team.GET(req(eve, "GET", base), idCtx(teamId)),
      await team.PATCH(req(eve, "PATCH", base, { name: "X" }), idCtx(teamId)),
      await team.DELETE(req(eve, "DELETE", base), idCtx(teamId)),
      await members.GET(req(eve, "GET", `${base}/memberships`), idCtx(teamId)),
      await member.PATCH(req(eve, "PATCH", `${base}/memberships/cy`, { role: "admin" }), memberCtx(teamId, "cy")),
      await member.DELETE(req(eve, "DELETE", `${base}/memberships/cy`), memberCtx(teamId, "cy")),
      await invitations.GET(req(eve, "GET", `${base}/invitations`), idCtx(teamId)),
      await invitations.POST(req(eve, "POST", `${base}/invitations`, { email: "x@example.com", role: "member" }), idCtx(teamId)),
      await invitation.DELETE(req(eve, "DELETE", `${base}/invitations/zz`), inviteCtx(teamId, "zz")),
    ];
    expect(answers.map((r) => r.status)).toEqual(Array(9).fill(404));
    expect((await json(await teams.GET(req(eve, "GET", "/api/v1/teams")))).data).toEqual([]);
  });
});
