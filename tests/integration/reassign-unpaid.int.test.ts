import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, bookingHost, payment } from "@/db/schema";
import { listReassignCandidates, reassignBooking } from "@/features/bookings/server/reassign";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import type { TeamActor } from "@/features/teams/server/access";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { removeMember } from "@/features/teams/server/removal";
import { testDatabase } from "./helpers";
import { adminWorld, booker, code, form, MON, NOW } from "./team-fixtures";

/**
 * PAY-003 / TEAM-011: a booking still awaiting payment is never handed to another host. There is no
 * payment flow for a reassignment yet, so the server refuses it, whatever the UI offers.
 */

const { db, close } = testDatabase();
afterAll(close);

const who = (id: string): TeamActor => ({ id, role: id === "ada" ? "admin" : "user" });
let teamId = "";
let reassigned: string[];
let cancelled: string[];
const hooks = { onReassigned: async (_tx: unknown, row: { id: string }) => void reassigned.push(row.id) };
const removalHooks = { ...hooks, onCancelled: async (_tx: unknown, row: { id: string }) => void cancelled.push(row.id) };

beforeEach(async () => {
  teamId = await adminWorld(db);
  reassigned = [];
  cancelled = [];
});

/** A round robin between cy and dee, booked at 09:00 Monday; `unpaid` leaves it waiting for its payment. */
async function roundRobinBooking(unpaid: boolean) {
  const et = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  await setHosts(db, who("ada"), teamId, et, { hosts: ["cy", "dee"].map((userId) => ({ userId, isFixed: false, weight: 100, priority: 2 })), roundRobinWindowDays: 30 });
  const target = (await resolveBookingTarget(db, { team: "acme", slug: "intro" }))!;
  const made = await createBooking(db, { host: target.host, hosts: target.hosts, hostsLabel: target.displayName, eventType: target.eventType, start: MON("09:00"), durationMin: 30, booker: booker(), guests: [], now: NOW });
  if (unpaid) {
    await db.update(booking).set({ status: "awaiting_payment" }).where(eq(booking.id, made.booking.id));
    await db.insert(payment).values({ id: "pay-1", bookingId: made.booking.id, provider: "stripe", amount: 5000, currency: "EUR", externalId: "cs_test_1", holdUntil: new Date(NOW + 15 * 60_000) });
  }
  return made.booking;
}

const row = async (id: string) => (await db.select().from(booking).where(eq(booking.id, id)))[0];

describe("reassigning a booking that waits for payment", () => {
  it("is refused by the server, by hand or automatically, and nothing changes", async () => {
    const b = await roundRobinBooking(true);
    const other = b.organizerId === "cy" ? "dee" : "cy";
    expect(await code(reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: other, now: NOW }, hooks))).toBe("AWAITING_PAYMENT");
    expect(await code(reassignBooking(db, { actorId: who(b.organizerId), bookingId: b.id, now: NOW }, hooks))).toBe("AWAITING_PAYMENT");
    expect(await code(listReassignCandidates(db, who("ada"), b.id, NOW))).toBe("AWAITING_PAYMENT");
    expect(await row(b.id)).toMatchObject({ organizerId: b.organizerId, status: "awaiting_payment" });
    expect(reassigned).toEqual([]);
  });

  it("still works for a paid booking, whose payment follows it", async () => {
    const b = await roundRobinBooking(false);
    await db.insert(payment).values({ id: "pay-2", bookingId: b.id, provider: "stripe", amount: 5000, currency: "EUR", externalId: "cs_test_2", status: "paid", holdUntil: new Date(NOW) });
    const other = b.organizerId === "cy" ? "dee" : "cy";
    const out = await reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: other, now: NOW }, hooks);
    expect(out.toUserId).toBe(other);
  });
});

describe("removing the member who organizes an unpaid booking, with reassign", () => {
  it("releases the unpaid booking instead of handing it over", async () => {
    const b = await roundRobinBooking(true);
    const result = await removeMember(db, { actorId: who("ada"), teamId, userId: b.organizerId, futureBookings: "reassign", now: NOW }, removalHooks);
    expect(result).toEqual({ cancelled: 1, reassigned: 0 });
    expect(await row(b.id)).toMatchObject({ organizerId: b.organizerId, status: "cancelled", cancelledBy: "host" });
    expect(cancelled).toEqual([b.id]);
    expect(reassigned).toEqual([]);
    const hosts = await db.select().from(bookingHost).where(eq(bookingHost.bookingId, b.id));
    expect(hosts.every((h) => !h.active)).toBe(true);
  });
});
