import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, bookingHost, bookingReassignment, membership } from "@/db/schema";
import { createBooking } from "@/features/bookings/server/service";
import { listReassignCandidates, reassignBooking, ReassignError } from "@/features/bookings/server/reassign";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { removeMember } from "@/features/teams/server/removal";
import { listMyTeams } from "@/features/teams/server/service";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, adminWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them ("ada" is a server admin). */
const who = (id: string): TeamActor => ({ id, role: id === "ada" ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

const hooks = { onReassigned: async () => {} };
const rrHosts = (ids: string[]) => ({ hosts: ids.map((userId) => ({ userId, isFixed: false, weight: 100, priority: 2 })), roundRobinWindowDays: 30 });

async function bookTeam(slug: string, start: number, n = 1) {
  const target = (await resolveBookingTarget(db, { team: "acme", slug }))!;
  return createBooking(db, { host: target.host, hosts: target.hosts, hostsLabel: target.displayName, eventType: target.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW });
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "OK";
  } catch (e) {
    if (e instanceof ReassignError) return e.code;
    throw e;
  }
}

async function setup(patch: Record<string, unknown> = {}, type: "round_robin" | "collective" = "round_robin") {
  const teamId = (await listMyTeams(db, "ada"))[0].id;
  const et = await createTeamEventType(db, who("ada"), teamId, type, form(patch));
  await setHosts(db, who("ada"), teamId, et, rrHosts(["cy", "dee"]));
  return { teamId, et };
}

describe("manual reassignment (TEAM-011)", () => {
  beforeEach(async () => {
    await adminWorld(db);
  });

  it("the organizer moves a booking to a named free host", async () => {
    await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const from = b.organizerId;
    const to = from === "cy" ? "dee" : "cy";
    const calls: string[] = [];
    const out = await reassignBooking(
      db,
      { actorId: who(from), bookingId: b.id, toUserId: to, now: NOW },
      { onReassigned: async (_tx, row, f) => void calls.push(`${row.organizerId}<-${f}`) },
    );
    expect(out.toUserId).toBe(to);
    const hosts = await db.select().from(bookingHost).where(eq(bookingHost.bookingId, b.id));
    expect(hosts.map((h) => h.userId)).toEqual([to]);
    const [hist] = await db.select().from(bookingReassignment);
    expect(hist).toMatchObject({ fromUserId: from, toUserId: to, actorId: from, kind: "manual" });
    expect(calls).toEqual([`${to}<-${from}`]);
  });

  it("an admin reassigns without naming a host: the selector picks and the kind is automatic", async () => {
    await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const out = await reassignBooking(db, { actorId: who("bob"), bookingId: b.id, reason: "sick", now: NOW }, hooks);
    expect(out.toUserId).not.toBe(b.organizerId);
    const [hist] = await db.select().from(bookingReassignment);
    expect(hist).toMatchObject({ kind: "automatic", actorId: "bob", reason: "sick" });
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.assignmentReason).toContain("Reassigned by Bob: sick");
  });

  it("only the organizer or a team admin may reassign; outsiders see nothing", async () => {
    await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const other = b.organizerId === "cy" ? "dee" : "cy";
    expect(await code(reassignBooking(db, { actorId: who(other), bookingId: b.id, now: NOW }, hooks))).toBe(
      "FORBIDDEN",
    );
    expect(await code(listReassignCandidates(db, who(other), b.id, NOW))).toBe("FORBIDDEN");
    expect(await code(reassignBooking(db, { actorId: who("eve"), bookingId: b.id, now: NOW }, hooks))).toBe(
      "NOT_FOUND",
    );
    expect(await code(listReassignCandidates(db, who("eve"), b.id, NOW))).toBe("NOT_FOUND");
    expect(await code(reassignBooking(db, { actorId: who("ada"), bookingId: "nope", now: NOW }, hooks))).toBe(
      "NOT_FOUND",
    );
    expect(await db.select().from(bookingReassignment)).toEqual([]);
  });

  it("a busy or non-pool target is refused", async () => {
    await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const to = b.organizerId === "cy" ? "dee" : "cy";
    // The target already has a booking at that time.
    const second = (await bookTeam("intro", MON("09:00"), 2)).booking;
    expect(second.organizerId).toBe(to);
    expect(
      await code(reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: to, now: NOW }, hooks)),
    ).toBe("HOST_BUSY");
    expect(await code(reassignBooking(db, { actorId: who("ada"), bookingId: b.id, now: NOW }, hooks))).toBe(
      "NO_FREE_HOST",
    );
    expect(
      await code(reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: "ada", now: NOW }, hooks)),
    ).toBe("NOT_A_HOST");
    expect(
      await code(
        reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: b.organizerId, now: NOW }, hooks),
      ),
    ).toBe("NOT_A_HOST");
  });

  it("collective types and started bookings are refused", async () => {
    const { teamId } = await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    expect(await code(reassignBooking(db, { actorId: who("ada"), bookingId: b.id, now: MON("09:00") }, hooks))).toBe(
      "IN_PAST",
    );
    const col = await createTeamEventType(db, who("ada"), teamId, "collective", form({ slug: "all" }));
    await setHosts(db, who("ada"), teamId, col, {
      hosts: [{ userId: "cy", isFixed: true, weight: 100, priority: 2 }],
      roundRobinWindowDays: 30,
    });
    const c = (await bookTeam("all", MON("11:00"))).booking;
    expect(await code(reassignBooking(db, { actorId: who("ada"), bookingId: c.id, now: NOW }, hooks))).toBe(
      "NOT_ROUND_ROBIN",
    );
  });

  it("a pending booking changes hands without the hook", async () => {
    await setup({ requiresConfirmation: true });
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    expect(b.status).toBe("pending");
    const calls: string[] = [];
    await reassignBooking(
      db,
      { actorId: who("ada"), bookingId: b.id, now: NOW },
      { onReassigned: async (_tx, row) => void calls.push(row.id) },
    );
    expect(calls).toEqual([]);
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).not.toBe(b.organizerId);
  });

  it("a reassignment and a new booking for the same host in one slot: exactly one wins", async () => {
    await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const to = b.organizerId === "cy" ? "dee" : "cy";
    // Either order is valid (the old organizer is free once moved); what must hold is no double booking.
    const results = await Promise.allSettled([
      reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: to, now: NOW }, hooks),
      bookTeam("intro", MON("09:00"), 2),
    ]);
    const hostsAt = await db.select().from(bookingHost).where(eq(bookingHost.active, true));
    // No host ever holds two overlapping bookings.
    const owners = hostsAt.map((h) => h.userId);
    expect(new Set(owners).size).toBe(owners.length);
    expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
  });

  it("lists candidates with their availability", async () => {
    await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const other = b.organizerId === "cy" ? "dee" : "cy";
    expect(await listReassignCandidates(db, who("bob"), b.id, NOW)).toEqual([
      { userId: other, name: other === "cy" ? "Cy" : "Dee", free: true },
    ]);
    await bookTeam("intro", MON("09:00"), 2);
    expect((await listReassignCandidates(db, who(b.organizerId), b.id, NOW))[0].free).toBe(false);
  });

  it("removing a member still reassigns, now with a history row", async () => {
    const { teamId } = await setup();
    const b = (await bookTeam("intro", MON("09:00"))).booking;
    const from = b.organizerId;
    await removeMember(
      db,
      { actorId: who("ada"), teamId, userId: from, futureBookings: "reassign", now: NOW },
      { onCancelled: async () => {}, onReassigned: async () => {} },
    );
    const [hist] = await db.select().from(bookingReassignment);
    expect(hist).toMatchObject({ fromUserId: from, kind: "member_removed", actorId: "ada" });
    expect(await db.select().from(membership).where(eq(membership.userId, from))).toEqual([]);
  });
});
