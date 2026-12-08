import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking } from "@/db/schema";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createBooking } from "@/features/bookings/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, type ApiAuth, booker, form, manager, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

// The route and the action read the shared database handle, the session, the queue and the env.
const session = vi.hoisted(() => ({ userId: "cy", role: "user" }));
const queued = vi.hoisted(() => ({ jobs: [] as { key: string; payload: Record<string, unknown> }[] }));
// These suites are not about the audit log (see audit-*.int.test.ts): the actions' audit source is the bare actor.
vi.mock("@/features/audit/server/request", () => ({ requestAuditSource: async (u: { id: string }) => ({ actor: { id: u.id } }) }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.userId, role: session.role }) }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", meetingServer: null }) }));
vi.mock("@/lib/jobs/enqueue", () => ({
  enqueue: async (key: string, payload: Record<string, unknown>) => {
    queued.jobs.push({ key, payload });
    return "job";
  },
}));

const { POST } = await import("@/app/api/v1/bookings/[uid]/reassign/route");
const { reassignAction } = await import("@/features/bookings/server/reassign-actions");


const call = (uid: string, key: ApiAuth, body: unknown) =>
  POST(
    new Request(`https://cal.test/api/v1/bookings/${uid}/reassign`, { method: "POST", headers: { ...key, "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ uid }) } as never,
  );

let teamId = "";

async function bookRoundRobin() {
  const et = await createTeamEventType(db, who("bob"), teamId, "round_robin", form());
  await setHosts(db, who("bob"), teamId, et, {
    hosts: ["cy", "dee"].map((userId) => ({ userId, isFixed: false, weight: 100, priority: 2 })),
    roundRobinWindowDays: 30,
  });
  const target = (await resolveBookingTarget(db, { team: "acme", slug: "intro" }))!;
  const { booking: b } = await createBooking(db, { host: target.host, hosts: target.hosts, hostsLabel: target.displayName, eventType: target.eventType, start: MON("09:00"), durationMin: 30, booker: booker(1), guests: [], now: NOW });
  return { b, from: b.organizerId, to: b.organizerId === "cy" ? "dee" : "cy" };
}

const WRITE = ["bookings:write"];

describe("reassign over the REST API and the action (TEAM-011)", () => {
  beforeEach(async () => {
    teamId = await world(db);
    // bob manages the team; cy and dee are members; ada and eve are not in it.
    await manager(db, teamId, "bob");
    session.userId = "cy";
    session.role = "user";
    resetApiRates();
    queued.jobs.length = 0;
    // The route and action read the clock themselves; the booking is on 5 Oct 2026.
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("the organizer's key moves the booking and the job names the previous host", async () => {
    const { b, from, to } = await bookRoundRobin();
    const res = await call(b.uid, await apiAuth(db, from, WRITE), { toUserId: to });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ uid: b.uid, status: "accepted" });
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).toBe(to);
    expect(queued.jobs).toEqual([{ key: "bookingProcess", payload: { bookingId: b.id, event: "reassigned", previousOrganizerId: from } }]);
  });

  it("the manager's key reassigns a teammate's booking, picking the host automatically", async () => {
    const { b, from } = await bookRoundRobin();
    const res = await call(b.uid, await apiAuth(db, "bob", WRITE), { reason: "sick" });
    expect(res.status).toBe(200);
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).not.toBe(from);
  });

  it("a signed-in admin outside the team reassigns, an app acting for that admin gets 404", async () => {
    const { b, from } = await bookRoundRobin();
    await adminActor(db, "ada");
    const refused = await call(b.uid, await apiAuth(db, "ada", WRITE), {});
    expect(refused.status).toBe(404);
    expect((await db.select().from(booking).where(eq(booking.id, b.id)))[0].organizerId).toBe(from);
    session.userId = "ada";
    session.role = "admin";
    const data = new FormData();
    data.set("bookingId", b.id);
    data.set("toUserId", "__auto");
    expect((await reassignAction({ status: "idle" }, data)).status).toBe("success");
    expect((await db.select().from(booking).where(eq(booking.id, b.id)))[0].organizerId).not.toBe(from);
  });

  it("a plain member gets 403, an outsider 404, and a key without bookings:write 403", async () => {
    const { b, from } = await bookRoundRobin();
    const other = from === "cy" ? "dee" : "cy";
    const forbidden = await call(b.uid, await apiAuth(db, other, WRITE), {});
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).error.code).toBe("forbidden");
    expect((await call(b.uid, await apiAuth(db, "eve", WRITE), {})).status).toBe(404);
    expect((await call("nope", await apiAuth(db, "bob", WRITE), {})).status).toBe(404);
    expect((await call(b.uid, await apiAuth(db, from, ["bookings:read"]), {})).status).toBe(403);
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).toBe(from);
    expect(queued.jobs).toEqual([]);
  });

  it("an unknown body field is a 400 validation_failed", async () => {
    const { b, from } = await bookRoundRobin();
    const res = await call(b.uid, await apiAuth(db, from, WRITE), { hostId: "dee" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("validation_failed");
  });

  it("a host who is not in the pool is a 409 conflict with a message", async () => {
    const { b, from } = await bookRoundRobin();
    const res = await call(b.uid, await apiAuth(db, from, WRITE), { toUserId: "eve" });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toBeTruthy();
  });

  it("the action gives a member who is not the organizer the forbidden message", async () => {
    const { b, from } = await bookRoundRobin();
    session.userId = from === "cy" ? "dee" : "cy";
    const data = new FormData();
    data.set("bookingId", b.id);
    data.set("toUserId", "__auto");
    const state = await reassignAction({ status: "idle" }, data);
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/organizer|admin/i);
  });

  it("the action moves a booking for the organizer, with __auto meaning automatic", async () => {
    const { b, from } = await bookRoundRobin();
    session.userId = from;
    const data = new FormData();
    data.set("bookingId", b.id);
    data.set("toUserId", "__auto");
    expect((await reassignAction({ status: "idle" }, data)).status).toBe("success");
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).not.toBe(from);
    expect(queued.jobs[0]).toMatchObject({ key: "bookingProcess", payload: { event: "reassigned", previousOrganizerId: from } });
  });
});
