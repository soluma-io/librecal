import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiIdempotency, attendee, booking, payment } from "@/db/schema";
import { holdSlot, listHostBookings } from "@/features/bookings/server/service";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, type ApiAuth, booker, form, manager, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

/** Booking and rescheduling through the REST API (API-009, API-011). */

const { db, close } = testDatabase();
afterAll(close);

const queued = vi.hoisted(() => ({ jobs: [] as { key: string; payload: Record<string, unknown> }[] }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/security/public-limits", async (orig) => ({ ...(await orig<typeof import("@/lib/security/public-limits")>()), clientIp: () => "203.0.113.7" }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));
vi.mock("@/lib/crypto/encryption", async (orig) => ({ ...(await orig<typeof import("@/lib/crypto/encryption")>()), cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }) }));
vi.mock("@/lib/jobs/enqueue", () => ({
  enqueue: async (key: string, payload: Record<string, unknown>) => {
    queued.jobs.push({ key, payload });
    return "job";
  },
}));

const { GET: list, POST: create } = await import("@/app/api/v1/bookings/route");
const { GET: read } = await import("@/app/api/v1/bookings/[uid]/route");
const { POST: reschedule } = await import("@/app/api/v1/bookings/[uid]/reschedule/route");
const { createBookingAction } = await import("@/features/bookings/server/public-actions");


let counter = 0;
const startIso = (hhmm: string) => new Date(MON(hhmm)).toISOString();
const attendeeBody = (email = "grace@example.com") => ({ name: "Grace", email, timeZone: "UTC" });

function post(key: ApiAuth, body: unknown, idem: string | null = `k${++counter}`) {
  return create(
    new Request("https://cal.test/api/v1/bookings", {
      method: "POST",
      headers: { ...key, "content-type": "application/json", ...(idem ? { "idempotency-key": idem } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

function move(key: ApiAuth, uid: string, body: unknown, idem: string | null = null) {
  return reschedule(
    new Request(`https://cal.test/api/v1/bookings/${uid}/reschedule`, {
      method: "POST",
      headers: { ...key, "content-type": "application/json", ...(idem ? { "idempotency-key": idem } : {}) },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ uid }) } as never,
  );
}

const ids: Record<string, string> = {};

async function personal(slug: string, patch: Record<string, unknown> = {}) {
  ids[slug] = await createEventType(db, "ada", form({ slug, title: slug, ...patch }), { defaultReminder: false });
  return ids[slug];
}

let teamId = "";

async function teamType(slug: string, hostId: string) {
  const et = await createTeamEventType(db, who("bob"), teamId, "round_robin", form({ slug, title: slug }));
  await setHosts(db, who("bob"), teamId, et, {
    hosts: [{ userId: hostId, isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  ids[slug] = et;
  return et;
}

const bookingCount = async () => (await db.select().from(booking)).length;

describe("POST /api/v1/bookings and /reschedule (API-009, API-011)", () => {
  beforeEach(async () => {
    teamId = await world(db);
    // bob manages the team; cy and dee are members; ada and eve are not in it.
    await manager(db, teamId, "bob");
    resetApiRates();
    queued.jobs.length = 0;
    counter = 0;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    await personal("intro");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("books the caller's own event type, marks the source and queues one job", async () => {
    const res = await post(await apiAuth(db, "ada", ["bookings:create"]), { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody(), notes: "hi" });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data).toMatchObject({ status: "accepted", notes: "hi", attendees: [{ email: "grace@example.com" }] });
    const [row] = await db.select().from(booking).where(eq(booking.uid, data.uid));
    expect(row.source).toBe("api");
    expect(queued.jobs.filter((j) => j.key === "bookingProcess")).toHaveLength(1);
    expect(queued.jobs[0].payload).toMatchObject({ bookingId: row.id, event: "created" });
  });

  it("replays the same key and body, refuses another body and a missing header", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const body = { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody() };
    const first = await post(key, body, "same");
    const again = await post(key, body, "same");
    expect(again.status).toBe(201);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect((await again.json()).data.uid).toBe((await first.json()).data.uid);
    expect(await bookingCount()).toBe(1);
    const other = await post(key, { ...body, start: startIso("10:00") }, "same");
    expect(other.status).toBe(409);
    expect((await other.json()).error.code).toBe("idempotency_conflict");
    const missing = await post(key, body, null);
    expect(missing.status).toBe(400);
    expect(await bookingCount()).toBe(1);
  });

  it("recovers when the idempotency row is gone: same booking, replayed, still one", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const body = { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody() };
    const first = await post(key, body, "crash");
    await db.delete(apiIdempotency);
    const again = await post(key, body, "crash");
    expect(again.status).toBe(201);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect((await again.json()).data.uid).toBe((await first.json()).data.uid);
    expect(await bookingCount()).toBe(1);
    expect(queued.jobs.filter((j) => j.key === "bookingProcess")).toHaveLength(1);
  });

  it("two keys racing for one free slot give one 201 and one 409 slot_unavailable", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const body = (email: string) => ({ eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody(email) });
    const results = await Promise.all([post(key, body("a@example.com")), post(key, body("b@example.com"))]);
    expect(results.map((r) => r.status).toSorted()).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect((await loser.json()).error.code).toBe("slot_unavailable");
    expect(await bookingCount()).toBe(1);
  });

  it("needs bookings:create and stays inside the caller's own event types and teams", async () => {
    const body = { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody() };
    expect((await post(await apiAuth(db, "ada", ["bookings:write"]), body)).status).toBe(403);
    expect((await post(await apiAuth(db, "bob", ["bookings:create"]), body)).status).toBe(404);
    await teamType("demo", "cy");
    await teamType("elsewhere", "dee");
    const team = (id: string, hhmm: string) => ({ eventTypeId: id, start: startIso(hhmm), attendee: attendeeBody() });
    expect((await post(await apiAuth(db, "cy", ["bookings:create"]), team(ids.demo, "09:00"))).status).toBe(201);
    expect((await post(await apiAuth(db, "cy", ["bookings:create"]), team(ids.elsewhere, "10:00"))).status).toBe(404);
    expect((await post(await apiAuth(db, "bob", ["bookings:create"]), team(ids.elsewhere, "10:00"))).status).toBe(201);
    expect((await post(await apiAuth(db, "eve", ["bookings:create"]), team(ids.demo, "11:00"))).status).toBe(404);
    // A member of the team who does not host it, and an admin acting through an app, get nothing.
    expect((await post(await apiAuth(db, "dee", ["bookings:create"]), team(ids.demo, "12:00"))).status).toBe(404);
    await adminActor(db, "eve");
    expect((await post(await apiAuth(db, "eve", ["bookings:create"]), team(ids.demo, "13:00"))).status).toBe(404);
  });

  it("books a link-only event type without a link, and refuses a blocked domain or an unoffered duration", async () => {
    await personal("private", { linkOnly: true });
    await personal("closed", { emailDomainRule: { mode: "block", domains: ["evil.com"] } });
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    expect((await post(key, { eventTypeId: ids.private, start: startIso("09:00"), attendee: attendeeBody() })).status).toBe(201);
    const blocked = await post(key, { eventTypeId: ids.closed, start: startIso("10:00"), attendee: attendeeBody("x@evil.com") });
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).error.code).toBe("validation_failed");
    const odd = await post(key, { eventTypeId: ids.intro, start: startIso("11:00"), duration: 17, attendee: attendeeBody() });
    expect(odd.status).toBe(400);
    expect((await odd.json()).error.code).toBe("validation_failed");
  });

  it("limits bookings per attendee email and per guest address to ten an hour", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const slot = (n: number) => startIso(`${String(9 + Math.floor(n / 2)).padStart(2, "0")}:${n % 2 ? "30" : "00"}`);
    for (let n = 0; n < 10; n++) expect((await post(key, { eventTypeId: ids.intro, start: slot(n), attendee: attendeeBody() })).status).toBe(201);
    const limited = await post(key, { eventTypeId: ids.intro, start: slot(10), attendee: attendeeBody() });
    expect(limited.status).toBe(429);
    expect((await limited.json()).error.code).toBe("rate_limited");

    // The next Monday: the first day's working hours are used up.
    const nextWeek = (n: number) => new Date(Date.parse(slot(n)) + 7 * 86_400_000).toISOString();
    for (let n = 0; n < 10; n++) expect((await post(key, { eventTypeId: ids.intro, start: nextWeek(n), attendee: attendeeBody(`p${n}@example.com`), guests: ["g@example.com"] })).status).toBe(201);
    const guestLimited = await post(key, { eventTypeId: ids.intro, start: nextWeek(10), attendee: attendeeBody("p10@example.com"), guests: ["g@example.com"] });
    expect(guestLimited.status).toBe(429);
  });

  it("a reservation lets its owner book a slot the hold blocks for everyone else", async () => {
    const host = (await findPublicHost(db, "ada"))!;
    const eventType = (await findPublicEventType(db, host.id, "intro"))!;
    await holdSlot(db, { host, eventType, start: MON("09:00"), durationMin: 30, token: "hold-token-hold-token-1", now: NOW });
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const body = { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody() };
    const blocked = await post(key, body);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.code).toBe("slot_unavailable");
    expect((await post(key, { ...body, reservationUid: "hold-token-hold-token-1" })).status).toBe(201);
  });

  it("the host moves a booking two hours later: old one cancelled by the host, attendee kept, strangers get 404", async () => {
    await personal("tight", { cancelCutoffMinutes: 10_000 });
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const made = await post(key, { eventTypeId: ids.tight, start: startIso("09:00"), attendee: attendeeBody(), guests: ["g@example.com"], notes: "keep" });
    const { uid } = (await made.json()).data;
    expect((await move(await apiAuth(db, "bob", ["bookings:create"]), uid, { start: startIso("11:00") })).status).toBe(404);

    const res = await move(key, uid, { start: startIso("11:00"), reason: "conflict" });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.uid).not.toBe(uid);
    expect(data).toMatchObject({ start: startIso("11:00"), notes: "keep", rescheduledFrom: { uid } });
    expect(data.attendees.map((a: { email: string }) => a.email).toSorted()).toEqual(["g@example.com", "grace@example.com"]);
    const [old] = await db.select().from(booking).where(eq(booking.uid, uid));
    expect(old).toMatchObject({ status: "cancelled", rescheduled: true, cancelledBy: "host", cancellationReason: "conflict" });
    const [fresh] = await db.select().from(booking).where(eq(booking.uid, data.uid));
    expect(fresh.source).toBe("reschedule");
    expect(queued.jobs.at(-1)!.payload).toMatchObject({ event: "rescheduled", previousBookingId: old.id });
    // A cancelled booking can't be moved again.
    expect((await move(key, uid, { start: startIso("13:00") })).status).toBe(409);
  });

  it("the same key and body on two bookings moves both", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const a = (await (await post(key, { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody("a@example.com") })).json()).data.uid;
    const b = (await (await post(key, { eventTypeId: ids.intro, start: startIso("10:00"), attendee: attendeeBody("b@example.com") })).json()).data.uid;
    const first = await move(key, a, { start: startIso("13:00") }, "same");
    const second = await move(key, b, { start: startIso("13:00") }, "same");
    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    // Same key and body but another booking is a separate request (own path), and the time was taken by the first.
    const third = await move(key, b, { start: startIso("14:00") }, "same");
    expect(third.status).toBe(409);
    const moved = await move(key, b, { start: startIso("14:00") }, "other");
    expect(moved.status).toBe(201);
  });

  it("createBookingAction still books with a sealed token and one job, and a booker's reschedule is the attendee's", async () => {
    const made = await createBookingAction({
      username: "ada",
      slug: "intro",
      start: MON("09:00"),
      duration: 30,
      booker: booker(1),
      idempotencyKey: crypto.randomUUID(),
    });
    if (!made.ok) throw new Error(made.message);
    const [row] = await db.select().from(booking).where(eq(booking.uid, made.data.uid));
    expect(row.manageTokenSealed).not.toBeNull();
    expect(queued.jobs.filter((j) => j.key === "bookingProcess")).toHaveLength(1);
    const token = new URL(made.data.redirect, "https://cal.test").searchParams.get("token")!;
    const moved = await createBookingAction({
      username: "ada",
      slug: "intro",
      start: MON("10:00"),
      duration: 30,
      booker: booker(1),
      idempotencyKey: crypto.randomUUID(),
      reschedule: { uid: made.data.uid, token },
    });
    expect(moved.ok).toBe(true);
    const [old] = await db.select().from(booking).where(eq(booking.uid, made.data.uid));
    expect(old).toMatchObject({ status: "cancelled", cancelledBy: "attendee" });
    expect(await db.select().from(attendee).where(eq(attendee.bookingId, old.id))).toHaveLength(1);
  });

  it("shows a booking's latest payment on GET, in the list and on the dashboard, and null without one (PAY-005)", async () => {
    const writer = await apiAuth(db, "ada", ["bookings:create"]);
    const paid = (await (await post(writer, { eventTypeId: ids.intro, start: startIso("09:00"), attendee: attendeeBody() })).json()).data;
    const free = (await (await post(writer, { eventTypeId: ids.intro, start: startIso("10:00"), attendee: attendeeBody("lin@example.com") })).json()).data;
    const [row] = await db.select({ id: booking.id }).from(booking).where(eq(booking.uid, paid.uid));
    const base = { bookingId: row.id, provider: "stripe" as const, amount: 5000, currency: "EUR", holdUntil: new Date(NOW + 15 * 60_000) };
    // An expired checkout first, then the one that was paid and partly refunded: only the latest counts.
    await db.insert(payment).values([
      { ...base, id: "pay-old", externalId: "cs_old", status: "expired", createdAt: new Date(NOW - 60_000) },
      { ...base, id: "pay-new", externalId: "cs_new", status: "partially_refunded", refundedAmount: 2500, createdAt: new Date(NOW) },
    ]);
    const expected = { amount: 5000, currency: "EUR", status: "partially_refunded", refundedAmount: 2500, expectedAmount: null, expectedCurrency: null, reviewedAt: null };

    const reader = await apiAuth(db, "ada", ["bookings:read"]);
    const one = await read(new Request(`https://cal.test/api/v1/bookings/${paid.uid}`, { headers: reader }), { params: Promise.resolve({ uid: paid.uid }) } as never);
    const view = (await one.json()).data;
    expect(view.payment).toEqual(expected);
    expect(JSON.stringify(view)).not.toContain("cs_new");

    const page = (await (await list(new Request("https://cal.test/api/v1/bookings", { headers: reader }))).json()).data as { uid: string; payment: unknown }[];
    expect(page.find((b) => b.uid === paid.uid)?.payment).toEqual(expected);
    expect(page.find((b) => b.uid === free.uid)?.payment).toBeNull();

    const dashboard = await listHostBookings(db, "ada", { tab: "upcoming", now: NOW });
    expect(dashboard.find((b) => b.uid === paid.uid)?.payment).toEqual({ ...expected, id: "pay-new" });
    expect(dashboard.find((b) => b.uid === free.uid)?.payment).toBeNull();
  });
});
