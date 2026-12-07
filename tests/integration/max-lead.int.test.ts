import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, bookingHost, eventType, eventTypeHost, eventTypeHostGroup } from "@/db/schema";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { createBooking, getTeamSlots } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { newId } from "@/lib/ids";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const host = (userId: string) => ({ userId, isFixed: false, weight: 100, priority: 2 });
let etId: string;

async function setup(hosts: string[], maxLead: number | null) {
  const teamId = await managedWorld(db);
  etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  await setHosts(db, who("ada"), teamId, etId, { hosts: hosts.map(host), roundRobinWindowDays: 30 });
  await db.update(eventType).set({ roundRobinMaxLead: maxLead }).where(eq(eventType.id, etId));
  invalidatePublicContext();
}

const target = async () => (await resolveBookingTarget(db, { team: "acme", slug: "intro" }))!;

async function insertBooking(userId: string, start: number, id = newId(), createdAt = new Date(NOW - 1000)) {
  await db.insert(booking).values({
    id, uid: `u-${id}`, manageTokenHash: `h-${id}`, icalUid: `i-${id}`, eventTypeId: etId, organizerId: userId, startAt: new Date(start), endAt: new Date(start + 1_800_000),
    timeZone: "UTC", status: "accepted", title: "x", createdAt,
  } as typeof booking.$inferInsert);
  await db.insert(bookingHost).values({ bookingId: id, userId, blockedStart: new Date(start), blockedEnd: new Date(start + 1_800_000), active: true } as typeof bookingHost.$inferInsert);
}

/** Gives `userId` n earlier bookings of this event type, on other days than the ones under test. */
async function preload(userId: string, n: number) {
  for (let i = 0; i < n; i++) await insertBooking(userId, MON("12:00") + (i + 1) * 86_400_000 + (userId.charCodeAt(0) % 7) * 3_600_000);
}

async function slotsAt(start: number) {
  const t = await target();
  const slots = await getTeamSlots(db, { eventType: t.eventType, durationMin: 30, window: { start, end: start + 30 * 60_000 }, now: NOW, hosts: t.hosts! });
  return slots.map((s) => s.start);
}

async function book(start: number, n = 1) {
  const t = await target();
  return createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW });
}

beforeEach(() => invalidatePublicContext());

describe("load-balancing threshold (maxLead)", () => {
  it("hides slots only an overloaded host can take, and books shared slots to the lighter host", async () => {
    await setup(["cy", "dee"], 2);
    await preload("cy", 5);
    await preload("dee", 1);
    await insertBooking("dee", MON("10:00"), "busy"); // dee is busy at 10:00, so only cy is free
    expect(await slotsAt(MON("10:00"))).toEqual([]);
    await expect(book(MON("10:00"), 2)).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
    expect(await slotsAt(MON("11:00"))).toEqual([MON("11:00")]);
    const { booking: b } = await book(MON("11:00"), 1);
    expect(b.organizerId).toBe("dee");
  });

  it("changes nothing with maxLead null", async () => {
    await setup(["cy", "dee"], null);
    await preload("cy", 5);
    await preload("dee", 1);
    await insertBooking("dee", MON("10:00"), "busy");
    expect(await slotsAt(MON("10:00"))).toEqual([MON("10:00")]);
    const { booking: b } = await book(MON("10:00"));
    expect(b.organizerId).toBe("cy");
  });

  it("applies the threshold within each group", async () => {
    await setup(["ada", "bob", "cy", "dee"], 2);
    for (const [position, [name, members]] of Object.entries({ ae: ["ada", "bob"], se: ["cy", "dee"] }).entries()) {
      await db.insert(eventTypeHostGroup).values({ id: `g-${name}`, eventTypeId: etId, name, position });
      for (const u of members) await db.update(eventTypeHost).set({ groupId: `g-${name}` }).where(eq(eventTypeHost.userId, u));
    }
    invalidatePublicContext();
    // group ae is level (ada 3, bob 3); group se is lopsided (cy 5, dee 1)
    await preload("ada", 3);
    await preload("bob", 3);
    await preload("cy", 5);
    await preload("dee", 1);
    await insertBooking("dee", MON("10:00"), "busy");
    expect(await slotsAt(MON("10:00"))).toEqual([]);
    const { booking: b } = await book(MON("11:00"));
    const hosts = (await db.select().from(bookingHost).where(eq(bookingHost.bookingId, b.id))).map((r) => r.userId);
    expect(hosts).toContain("dee");
    expect(hosts).not.toContain("cy");
  });
});
