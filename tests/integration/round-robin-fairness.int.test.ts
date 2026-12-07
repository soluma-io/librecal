import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { booking, bookingHost, eventType, eventTypeHost, user } from "@/db/schema";
import { roundRobinStats } from "@/features/bookings/server/rr-counts";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const host = (userId: string) => ({ userId, isFixed: false, weight: 100, priority: 2 });
const DAY = 86_400_000;
const SLOTS = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"];

async function setup(hosts = ["cy", "dee"]) {
  const teamId = await managedWorld(db);
  const id = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  await setHosts(db, who("ada"), teamId, id, { hosts: hosts.map(host), roundRobinWindowDays: 30 });
  return { teamId, id };
}

const typeRow = async (id: string) => (await db.select().from(eventType).where(eq(eventType.id, id)))[0];

async function book(start: number, n = 1) {
  const target = await resolveBookingTarget(db, { team: "acme", slug: "intro" });
  if (!target) throw new Error("no target");
  const { booking: b } = await createBooking(db, {
    host: target.host,
    hosts: target.hosts,
    hostsLabel: target.displayName,
    eventType: target.eventType,
    start,
    durationMin: 30,
    booker: booker(n),
    guests: [],
    now: NOW,
  });
  return b;
}

/** Moves a booking's start and creation time without touching its host blocks. */
const place = (id: string, patch: { startAt?: number; createdAt?: number }) =>
  db
    .update(booking)
    .set({
      ...(patch.startAt !== undefined && {
        startAt: new Date(patch.startAt),
        endAt: new Date(patch.startAt + 30 * 60_000),
      }),
      ...(patch.createdAt !== undefined && { createdAt: new Date(patch.createdAt) }),
    })
    .where(eq(booking.id, id));

const stats = async (id: string, hostIds: string[], now = NOW) => roundRobinStats(db, await typeRow(id), hostIds, now);
const load = async (id: string, userId: string, now = NOW) =>
  (await stats(id, [userId], now)).candidates.get(userId)?.recentBookings ?? 0;

describe("round-robin counts (TEAM-015)", () => {
  it("counts booking_host rows, so a non-organizer host carries load", async () => {
    const { id } = await setup();
    const b = await book(MON("10:00"));
    expect(b.organizerId).toBe("cy");
    await db
      .insert(bookingHost)
      .values({ bookingId: b.id, userId: "dee", blockedStart: b.startAt, blockedEnd: b.endAt, active: true });
    const { candidates } = await stats(id, ["cy", "dee"]);
    expect(candidates.get("cy")?.recentBookings).toBe(1);
    expect(candidates.get("dee")?.recentBookings).toBe(1);
    expect(candidates.get("dee")?.lastBookedAt).toBe(b.createdAt.getTime());
  });

  it("picks as before with the defaults and says why", async () => {
    await setup();
    expect((await book(MON("10:00"))).organizerId).toBe("cy");
    const second = await book(MON("11:00"), 2);
    expect(second.organizerId).toBe("dee");
    expect(second.assignmentReason).toBe(
      "Lowest weighted load: 0 bookings in the last 30 days at weight 100, vs Cy with 1 at weight 100.",
    );
  });

  it("rolling counts bookings starting inside the window", async () => {
    const { id } = await setup();
    const b = await book(MON("10:00"));
    await place(b.id, { startAt: NOW - 30 * DAY - 1 });
    expect(await load(id, "cy")).toBe(0);
    await place(b.id, { startAt: NOW - 30 * DAY });
    const s = await stats(id, ["cy"]);
    expect(s.candidates.get("cy")?.recentBookings).toBe(1);
    expect(s.options).toEqual({ ordering: "weighted_load", weightsEnabled: true, periodLabel: "in the last 30 days" });
  });

  describe("calendar periods in the owner's time zone", () => {
    // 2026-10-05T03:00Z is Sunday 23:00 on 4 October in New York (EDT, UTC-4).
    const now = Date.parse("2026-10-05T03:00:00Z");
    const cases = [
      { reset: "day", label: "today", start: "2026-10-04T04:00:00Z" },
      { reset: "week", label: "this week", start: "2026-09-28T04:00:00Z" },
      { reset: "month", label: "this month", start: "2026-10-01T04:00:00Z" },
    ] as const;

    for (const c of cases) {
      it(`${c.reset} starts at local midnight`, async () => {
        const { id } = await setup();
        await db.update(user).set({ timeZone: "America/New_York" }).where(eq(user.id, "ada"));
        await db.update(eventType).set({ roundRobinReset: c.reset }).where(eq(eventType.id, id));
        const before = await book(MON("10:00"));
        const after = await book(MON("11:00"), 2);
        await place(before.id, { startAt: Date.parse(c.start) - 1 });
        await place(after.id, { startAt: Date.parse(c.start) });
        // Both bookings are Cy's, whatever the selector picked.
        await db.delete(bookingHost).where(eq(bookingHost.bookingId, before.id));
        await db.delete(bookingHost).where(eq(bookingHost.bookingId, after.id));
        await db
          .insert(bookingHost)
          .values(
            [before, after].map((x) => ({
              bookingId: x.id,
              userId: "cy",
              blockedStart: x.startAt,
              blockedEnd: x.endAt,
              active: true,
            })),
          );
        const s = await stats(id, ["cy"], now);
        expect(s.candidates.get("cy")?.recentBookings).toBe(1);
        expect(s.options.periodLabel).toBe(c.label);
      });
    }

    it("stops at the end of the period", async () => {
      const { id } = await setup();
      await db.update(user).set({ timeZone: "America/New_York" }).where(eq(user.id, "ada"));
      await db.update(eventType).set({ roundRobinReset: "day" }).where(eq(eventType.id, id));
      const b = await book(MON("10:00"));
      await place(b.id, { startAt: Date.parse("2026-10-05T04:00:00Z") }); // local midnight tomorrow
      expect(await load(id, "cy", now)).toBe(0);
    });
  });

  it("the created and start bases count different bookings", async () => {
    const { id } = await setup();
    const b = await book(MON("10:00"));
    await place(b.id, { startAt: NOW + 5 * DAY, createdAt: NOW - 40 * DAY });
    await db.update(eventType).set({ roundRobinBasis: "start" }).where(eq(eventType.id, id));
    expect(await load(id, "cy")).toBe(1);
    await db.update(eventType).set({ roundRobinBasis: "created" }).where(eq(eventType.id, id));
    expect(await load(id, "cy")).toBe(0);
  });

  it("leaves host no-shows out when asked to", async () => {
    const { id } = await setup();
    const b = await book(MON("10:00"));
    await db.update(booking).set({ hostNoShow: true }).where(eq(booking.id, b.id));
    expect(await load(id, "cy")).toBe(1);
    await db.update(eventType).set({ roundRobinIncludeNoShows: false }).where(eq(eventType.id, id));
    expect(await load(id, "cy")).toBe(0);
  });

  describe("a host added mid-period", () => {
    async function withNewHost(adjust: boolean) {
      const { teamId, id } = await setup();
      for (const [i, s] of SLOTS.slice(0, 6).entries()) await book(MON(s), i + 1);
      await setHosts(db, who("ada"), teamId, id, {
        hosts: [host("cy"), host("dee"), host("bob")],
        roundRobinWindowDays: 30,
      });
      await db
        .update(eventTypeHost)
        .set({ addedAt: new Date(NOW - 90 * DAY) })
        .where(eq(eventTypeHost.userId, "cy"));
      await db
        .update(eventTypeHost)
        .set({ addedAt: new Date(NOW - 90 * DAY) })
        .where(eq(eventTypeHost.userId, "dee"));
      await db
        .update(eventTypeHost)
        .set({ addedAt: new Date(NOW - DAY) })
        .where(eq(eventTypeHost.userId, "bob"));
      await db.update(eventType).set({ roundRobinAdjustNewHosts: adjust }).where(eq(eventType.id, id));
      return id;
    }
    const nextThree = async () => {
      const out: string[] = [];
      for (const [i, t] of SLOTS.slice(6).entries()) out.push((await book(MON(t), i + 10)).organizerId);
      return out;
    };

    it("is credited when the adjustment is on, so they are not flooded", async () => {
      const id = await withNewHost(true);
      const s = await stats(id, ["cy", "dee", "bob"]);
      expect(s.candidates.get("bob")?.creditedBookings).toBe(2); // round(6 x 100 / 300)
      expect(s.candidates.get("cy")?.creditedBookings).toBe(0);
      expect((await nextThree()).filter((u) => u === "bob")).toHaveLength(1);
    });

    it("takes every booking until level when the adjustment is off", async () => {
      await withNewHost(false);
      expect(await nextThree()).toEqual(["bob", "bob", "bob"]);
    });
  });
});
