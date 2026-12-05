import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking } from "@/db/schema";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createBooking } from "@/features/bookings/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { listMyTeams } from "@/features/teams/server/service";
import { answerConnect, pollConnect, startConnect } from "@/features/api/server/connect";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, world } from "./team-fixtures";

const { db, close } = testDatabase();
afterAll(close);

// The route and the action read the shared database handle, the session, the queue and the env.
const session = vi.hoisted(() => ({ userId: "cy" }));
const queued = vi.hoisted(() => ({ jobs: [] as { key: string; payload: Record<string, unknown> }[] }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.userId }) }));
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

async function keyFor(userId: string, scopes: string[]) {
  const flow = await startConnect(db, { appName: "Test app", scopes, now: NOW });
  expect(await answerConnect(db, { loginToken: flow.loginToken, userId, allow: true, now: NOW })).toBe(true);
  const polled = await pollConnect(db, { pollToken: flow.pollToken, now: NOW });
  if (polled.state !== "approved") throw new Error(polled.state);
  return polled.key;
}

const call = (uid: string, key: string, body: unknown) =>
  POST(
    new Request(`https://cal.test/api/v1/bookings/${uid}/reassign`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ uid }) } as never,
  );

async function bookRoundRobin() {
  const teamId = (await listMyTeams(db, "ada"))[0].id;
  const et = await createTeamEventType(db, "ada", teamId, "round_robin", form());
  await setHosts(db, "ada", teamId, et, { hosts: ["cy", "dee"].map((userId) => ({ userId, isFixed: false, weight: 100, priority: 2 })), roundRobinWindowDays: 30 });
  const target = (await resolveBookingTarget(db, { team: "acme", slug: "intro" }))!;
  const { booking: b } = await createBooking(db, { host: target.host, hosts: target.hosts, hostsLabel: target.displayName, eventType: target.eventType, start: MON("09:00"), durationMin: 30, booker: booker(1), guests: [], now: NOW });
  return { b, from: b.organizerId, to: b.organizerId === "cy" ? "dee" : "cy" };
}

const WRITE = ["bookings:write"];

describe("reassign over the REST API and the action (TEAM-011)", () => {
  beforeEach(async () => {
    await world(db);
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
    const res = await call(b.uid, await keyFor(from, WRITE), { toUserId: to });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ uid: b.uid, status: "accepted" });
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).toBe(to);
    expect(queued.jobs).toEqual([{ key: "bookingProcess", payload: { bookingId: b.id, event: "reassigned", previousOrganizerId: from } }]);
  });

  it("an admin's key reassigns a teammate's booking, picking the host automatically", async () => {
    const { b, from } = await bookRoundRobin();
    const res = await call(b.uid, await keyFor("bob", WRITE), { reason: "sick" });
    expect(res.status).toBe(200);
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).not.toBe(from);
  });

  it("a plain member gets 403, an outsider 404, and a key without bookings:write 403", async () => {
    const { b, from } = await bookRoundRobin();
    const other = from === "cy" ? "dee" : "cy";
    const forbidden = await call(b.uid, await keyFor(other, WRITE), {});
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).error.code).toBe("forbidden");
    expect((await call(b.uid, await keyFor("eve", WRITE), {})).status).toBe(404);
    expect((await call("nope", await keyFor("bob", WRITE), {})).status).toBe(404);
    expect((await call(b.uid, await keyFor(from, ["bookings:read"]), {})).status).toBe(403);
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).toBe(from);
    expect(queued.jobs).toEqual([]);
  });

  it("an unknown body field is a 400 validation_failed", async () => {
    const { b, from } = await bookRoundRobin();
    const res = await call(b.uid, await keyFor(from, WRITE), { hostId: "dee" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("validation_failed");
  });

  it("a host who is not in the pool is a 409 conflict with a message", async () => {
    const { b, from } = await bookRoundRobin();
    const res = await call(b.uid, await keyFor(from, WRITE), { toUserId: "eve" });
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
