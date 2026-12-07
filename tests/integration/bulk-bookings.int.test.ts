import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { attendee, booking } from "@/db/schema";
import type { BookingActionJobs } from "@/features/api/server/booking-actions";
import { bulkCancel, bulkNoShow, bulkRequestReschedule, MAX_BULK } from "@/features/bookings/server/bulk";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createEventType } from "@/features/event-types/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { createCipher } from "@/lib/crypto/encryption";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });
const APP = "https://cal.example.com";

type Calls = { process: { bookingId: string; event: string }[]; emails: unknown[]; noShow: string[] };
let calls: Calls;
const jobs: BookingActionJobs = {
  async bookingProcess(_tx, payload) {
    calls.process.push({ bookingId: payload.bookingId, event: payload.event });
  },
  async emailSend(payload) {
    calls.emails.push(payload);
  },
  async noShowChanged(bookingId) {
    calls.noShow.push(bookingId);
  },
};

let n = 0;
async function bookOn(target: Parameters<typeof resolveBookingTarget>[1], start: number, guests: string[] = []) {
  const t = (await resolveBookingTarget(db, target))!;
  n += 1;
  const created = await createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests, now: NOW });
  await db.update(booking).set({ manageTokenSealed: cipher.encrypt(created.token, created.booking.id) }).where(eq(booking.id, created.booking.id));
  return created.booking.id;
}

let adas: string[];
let bobs: string;
let teamCy: string[];
let teamBob: string;

beforeEach(async () => {
  calls = { process: [], emails: [], noShow: [] };
  const teamId = await managedWorld(db);
  await createEventType(db, "ada", form({ title: "Ada", slug: "ada-ev" }));
  await createEventType(db, "bob", form({ title: "Bob", slug: "bob-ev" }));
  adas = [];
  for (const [i, t] of ["09:00", "10:00", "11:00"].entries()) adas.push(await bookOn({ username: "ada", slug: "ada-ev" }, MON(t), i === 0 ? ["g@example.com"] : []));
  bobs = await bookOn({ username: "bob", slug: "bob-ev" }, MON("09:00"));
  const rrCy = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr-cy" }));
  await setHosts(db, who("ada"), teamId, rrCy, {
    hosts: [{ userId: "cy", isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  const rrBob = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr-bob" }));
  await setHosts(db, who("ada"), teamId, rrBob, {
    hosts: [{ userId: "bob", isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  teamCy = [await bookOn({ team: "acme", slug: "rr-cy" }, MON("13:00")), await bookOn({ team: "acme", slug: "rr-cy" }, MON("14:00"))];
  teamBob = await bookOn({ team: "acme", slug: "rr-bob" }, MON("15:00"));
});

const AFTER = MON("20:00");

describe("bulk cancel (BKG-015)", () => {
  it("cancels the actor's bookings, refuses someone else's, and queues one job each", async () => {
    const out = await bulkCancel(db, jobs, { actorId: who("ada"), bookingIds: [...adas, bobs], now: NOW });
    expect(out).toEqual([...adas.map((bookingId) => ({ bookingId, ok: true })), { bookingId: bobs, ok: false, code: "NOT_FOUND" }]);
    expect(calls.process.map((c) => c.event)).toEqual(["cancelled", "cancelled", "cancelled"]);
    expect(calls.process.map((c) => c.bookingId).toSorted()).toEqual([...adas].toSorted());
    const [row] = await db.select({ status: booking.status }).from(booking).where(eq(booking.id, bobs));
    expect(row.status).not.toBe("cancelled");
  });

  it("lets a team admin cancel team bookings organized by a member", async () => {
    const out = await bulkCancel(db, jobs, { actorId: who("bob"), bookingIds: teamCy, now: NOW });
    expect(out.every((r) => r.ok)).toBe(true);
    expect(calls.process).toHaveLength(2);
  });

  it("reports a team booking cancelled by a plain member as not found", async () => {
    const out = await bulkCancel(db, jobs, { actorId: who("cy"), bookingIds: [teamBob], now: NOW });
    expect(out).toEqual([{ bookingId: teamBob, ok: false, code: "NOT_FOUND" }]);
    expect(calls.process).toEqual([]);
  });

  it("reports an already cancelled booking and carries on", async () => {
    await bulkCancel(db, jobs, { actorId: who("ada"), bookingIds: [adas[0]], now: NOW });
    calls.process = [];
    const out = await bulkCancel(db, jobs, { actorId: who("ada"), bookingIds: adas, now: NOW });
    expect(out.map((r) => (r.ok ? "ok" : r.code))).toEqual(["ALREADY_CANCELLED", "ok", "ok"]);
    expect(calls.process).toHaveLength(2);
  });

  it("processes a repeated id once", async () => {
    const out = await bulkCancel(db, jobs, { actorId: who("ada"), bookingIds: [adas[0], adas[0]], now: NOW });
    expect(out).toEqual([{ bookingId: adas[0], ok: true }]);
  });

  it("refuses more than MAX_BULK ids before anything changes", async () => {
    const ids = [adas[0], ...Array.from({ length: MAX_BULK }, (_, i) => `x${i}`)];
    expect(ids).toHaveLength(MAX_BULK + 1);
    await expect(bulkCancel(db, jobs, { actorId: who("ada"), bookingIds: ids, now: NOW })).rejects.toThrow();
    const [row] = await db.select({ status: booking.status }).from(booking).where(eq(booking.id, adas[0]));
    expect(row.status).not.toBe("cancelled");
    expect(calls.process).toEqual([]);
  });
});

describe("bulk request reschedule", () => {
  it("emails each booker, and refuses a recurring booking", async () => {
    await db.update(booking).set({ recurringSeriesId: "series-1" }).where(eq(booking.id, adas[2]));
    const out = await bulkRequestReschedule(db, cipher, jobs, { actorId: "ada", bookingIds: adas, message: "Sorry", now: NOW, appUrl: APP });
    expect(out.map((r) => (r.ok ? "ok" : r.code))).toEqual(["ok", "ok", "RESCHEDULE_NOT_ALLOWED"]);
    expect(calls.emails).toHaveLength(2);
  });

  it("treats someone else's booking as not found", async () => {
    const out = await bulkRequestReschedule(db, cipher, jobs, { actorId: "ada", bookingIds: [bobs], now: NOW, appUrl: APP });
    expect(out).toEqual([{ bookingId: bobs, ok: false, code: "NOT_FOUND" }]);
    expect(calls.emails).toEqual([]);
  });
});

describe("bulk no-show", () => {
  it("marks every non-guest attendee of past bookings and notifies once per booking", async () => {
    const out = await bulkNoShow(db, jobs, { actorId: "ada", bookingIds: adas.slice(0, 2), who: "attendees", noShow: true, now: AFTER });
    expect(out.every((r) => r.ok)).toBe(true);
    expect(calls.noShow).toEqual(adas.slice(0, 2));
    const rows = await db.select().from(attendee).where(eq(attendee.bookingId, adas[0]));
    expect(rows.filter((a) => !a.isGuest).every((a) => a.noShow)).toBe(true);
    expect(rows.filter((a) => a.isGuest).every((a) => !a.noShow)).toBe(true);
  });

  it("marks the host", async () => {
    const out = await bulkNoShow(db, jobs, { actorId: "ada", bookingIds: [adas[1]], who: "host", noShow: true, now: AFTER });
    expect(out).toEqual([{ bookingId: adas[1], ok: true }]);
    const [row] = await db.select({ h: booking.hostNoShow }).from(booking).where(eq(booking.id, adas[1]));
    expect(row.h).toBe(true);
  });

  it("refuses a booking that has not started", async () => {
    const out = await bulkNoShow(db, jobs, { actorId: "ada", bookingIds: [adas[0]], who: "attendees", noShow: true, now: NOW });
    expect(out).toEqual([{ bookingId: adas[0], ok: false, code: "NOT_ALLOWED" }]);
    expect(calls.noShow).toEqual([]);
  });

  it("treats someone else's booking as not found", async () => {
    const out = await bulkNoShow(db, jobs, { actorId: "ada", bookingIds: [bobs], who: "attendees", noShow: true, now: AFTER });
    expect(out).toEqual([{ bookingId: bobs, ok: false, code: "NOT_FOUND" }]);
  });
});
