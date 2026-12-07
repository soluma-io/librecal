import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, bookingHost, eventType, eventTypeHost, eventTypeHostGroup } from "@/db/schema";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { reassignBooking } from "@/features/bookings/server/reassign";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { removeMember } from "@/features/teams/server/removal";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, adminWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them ("ada" is a server admin). */
const who = (id: string): TeamActor => ({ id, role: id === "ada" ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

const noHooks = { onCancelled: async () => {}, onReassigned: async () => {} };
const host = (userId: string, priority = 2) => ({ userId, isFixed: false, weight: 100, priority });

let teamId: string;
let etId: string;

/** Hosts per group, e.g. `{ ae: ["ada"], se: ["cy", "dee"] }`; groups are positioned in key order. */
async function setup(groups: Record<string, string[]>, patch: Record<string, unknown> = {}) {
  teamId = await adminWorld(db);
  etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form(patch));
  await setHosts(db, who("ada"), teamId, etId, {
    hosts: Object.values(groups)
      .flat()
      .map((u) => host(u)),
    roundRobinWindowDays: 30,
  });
  await placeGroups(groups);
}

async function placeGroups(groups: Record<string, string[]>) {
  for (const [position, [name, members]] of Object.entries(groups).entries()) {
    const id = `g-${name}`;
    await db.insert(eventTypeHostGroup).values({ id, eventTypeId: etId, name, position }).onConflictDoNothing();
    for (const userId of members) await db.update(eventTypeHost).set({ groupId: id }).where(and(eq(eventTypeHost.eventTypeId, etId), eq(eventTypeHost.userId, userId)));
  }
  invalidatePublicContext();
}

async function book(start: number, n = 1, reschedule?: { uid: string; token: string }) {
  const t = (await resolveBookingTarget(db, { team: "acme", slug: "intro" }))!;
  return createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW, reschedule });
}

const activeHosts = async (bookingId: string) =>
  (await db.select({ u: bookingHost.userId }).from(bookingHost).where(and(eq(bookingHost.bookingId, bookingId), eq(bookingHost.active, true)))).map((r) => r.u).toSorted();

beforeEach(() => invalidatePublicContext());

describe("round-robin host groups (TEAM-014)", () => {
  it("gives a booking one host from each group, all blocking the time", async () => {
    await setup({ ae: ["ada", "bob"], se: ["cy", "dee"] });
    const { booking: b } = await book(MON("09:00"));
    const hosts = await activeHosts(b.id);
    expect(hosts).toHaveLength(2);
    expect(hosts.filter((u) => ["ada", "bob"].includes(u))).toHaveLength(1);
    expect(hosts.filter((u) => ["cy", "dee"].includes(u))).toHaveLength(1);
    expect(["ada", "bob"]).toContain(b.organizerId); // the first group's pick organizes
    expect(b.assignmentReason).toMatch(/^ae: .*; se: /);
  });

  it("ignores a group with no hosts", async () => {
    await setup({ ae: ["ada"] });
    await db.insert(eventTypeHostGroup).values({ id: "g-empty", eventTypeId: etId, name: "empty", position: 0 });
    const { booking: b } = await book(MON("09:00"));
    expect(await activeHosts(b.id)).toEqual(["ada"]);
  });

  it("refuses a time when one group has nobody free", async () => {
    await setup({ ae: ["ada", "bob"], se: ["cy"] });
    await book(MON("09:00"));
    await expect(book(MON("09:00"), 2)).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
  });

  it("balances load per group: two equal hosts of group 2 split 10 bookings 5/5", async () => {
    await setup({ ae: ["ada"], se: ["cy", "dee"] });
    const times = Array.from({ length: 10 }, (_, i) => MON(`${String(9 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`));
    const counts: Record<string, number> = { cy: 0, dee: 0 };
    for (const [i, start] of times.entries()) {
      const { booking: b } = await book(start, i + 1);
      for (const u of await activeHosts(b.id)) if (u in counts) counts[u] += 1;
    }
    expect(counts).toEqual({ cy: 5, dee: 5 });
  });

  it("reassigns the organizer only within the organizer's group", async () => {
    await setup({ ae: ["ada", "bob"], se: ["cy", "dee"] });
    const { booking: b } = await book(MON("09:00"));
    const from = b.organizerId;
    const before = await activeHosts(b.id);
    const { toUserId } = await reassignBooking(
      db,
      { actorId: who("ada"), bookingId: b.id, now: NOW },
      { onReassigned: async () => {} },
    );
    expect(toUserId).toBe(from === "ada" ? "bob" : "ada");
    const after = await activeHosts(b.id);
    expect(after.filter((u) => u === "cy" || u === "dee")).toEqual(before.filter((u) => u === "cy" || u === "dee"));
  });

  describe("same host on reschedule", () => {
    /** Three bookings land on ada and cy while they are the only hosts; bob and dee then join their groups. */
    async function crowded() {
      await setup({ ae: ["ada"], se: ["cy"] });
      await db.update(eventType).set({ rescheduleWithSameHost: true }).where(eq(eventType.id, etId));
      await book(MON("09:00"), 1);
      await book(MON("10:00"), 2);
      const third = await book(MON("11:00"), 3);
      await db.insert(eventTypeHost).values([
        { eventTypeId: etId, userId: "bob", groupId: "g-ae", position: 5 },
        { eventTypeId: etId, userId: "dee", groupId: "g-se", position: 6 },
      ]);
      invalidatePublicContext();
      return third;
    }

    it("keeps both previous hosts", async () => {
      const third = await crowded();
      const moved = await book(MON("14:00"), 3, { uid: third.booking.uid, token: third.token });
      expect(await activeHosts(moved.booking.id)).toEqual(["ada", "cy"]);
    });

    it("re-picks a group whose host left and keeps the other group's host", async () => {
      const third = await crowded();
      await db.delete(eventTypeHost).where(and(eq(eventTypeHost.eventTypeId, etId), eq(eventTypeHost.userId, "cy")));
      invalidatePublicContext();
      const moved = await book(MON("14:00"), 3, { uid: third.booking.uid, token: third.token });
      expect(await activeHosts(moved.booking.id)).toEqual(["ada", "dee"]);
    });
  });

  describe("removing a group host", () => {
    it("replaces a non-organizer with the other host of the same group", async () => {
      await setup({ ae: ["ada"], se: ["cy", "dee"] });
      const { booking: b } = await book(MON("09:00"));
      const leaving = (await activeHosts(b.id)).find((u) => u === "cy" || u === "dee")!;
      const stays = leaving === "cy" ? "dee" : "cy";
      await removeMember(
        db,
        { actorId: who("ada"), teamId, userId: leaving, futureBookings: "reassign", now: NOW },
        noHooks,
      );
      const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
      expect(row.organizerId).toBe("ada");
      expect(row.status).toBe("accepted");
      expect(await activeHosts(b.id)).toEqual(["ada", stays]);
    });

    it("drops them when nobody in the group is free; the meeting stays with the organizer", async () => {
      await setup({ ae: ["ada"], se: ["cy"] });
      const { booking: b } = await book(MON("09:00"));
      await removeMember(
        db,
        { actorId: who("ada"), teamId, userId: "cy", futureBookings: "reassign", now: NOW },
        noHooks,
      );
      const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
      expect(row.status).toBe("accepted");
      expect(row.organizerId).toBe("ada");
      expect(await activeHosts(b.id)).toEqual(["ada"]);
    });
  });
});
