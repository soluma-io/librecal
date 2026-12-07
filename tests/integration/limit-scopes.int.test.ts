import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, team } from "@/db/schema";
import { explainDay } from "@/features/bookings/server/explain";
import { reassignBooking, ReassignError } from "@/features/bookings/server/reassign";
import { createBooking, getAvailableSlots, getTeamSlots } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createEventType } from "@/features/event-types/server/service";
import { saveUserLimits } from "@/features/settings/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { removeMember } from "@/features/teams/server/removal";
import { updateTeam, updateTeamLimits } from "@/features/teams/server/service";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, adminWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them ("ada" is a server admin). */
const who = (id: string): TeamActor => ({ id, role: id === "ada" ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

const MONDAY = { start: MON("00:00"), end: MON("00:00") + 86_400_000 };
const hooks = { onCancelled: async () => {}, onReassigned: async () => {} };
const rrHosts = (ids: string[]) => ({ hosts: ids.map((userId, i) => ({ userId, isFixed: false, weight: 100, priority: 4 - i })), roundRobinWindowDays: 30 });
const acme = (extra: Record<string, unknown> = {}) => ({ name: "Acme", slug: "acme", logoUrl: null, brandColor: null, ...extra });
let teamId: string;

async function target(key: Parameters<typeof resolveBookingTarget>[1]) {
  return (await resolveBookingTarget(db, key))!;
}
async function bookOn(key: Parameters<typeof resolveBookingTarget>[1], start: number, n = 1) {
  const t = await target(key);
  return createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW });
}
async function personalSlots(username: string, slug: string) {
  const t = await target({ username, slug });
  return getAvailableSlots(db, { host: t.host, eventType: t.eventType, durationMin: 30, window: MONDAY, now: NOW });
}
const userLimit = (userId: string, bookingLimits: object, durationLimits: object = {}) => saveUserLimits(db, userId, { bookingLimits, durationLimits });

beforeEach(async () => {
  teamId = await adminWorld(db);
  await createEventType(db, "cy", form({ title: "Own", slug: "own" }));
  await createEventType(db, "cy", form({ title: "Other", slug: "other" }));
});

describe("saved limits apply when slots are computed (TEAM-017)", () => {
  it("a user's saved limit removes their slots across event types", async () => {
    expect((await personalSlots("cy", "own")).length).toBeGreaterThan(0);
    await userLimit("cy", { day: 1 });
    await bookOn({ username: "cy", slug: "other" }, MON("09:00"));
    expect(await personalSlots("cy", "own")).toEqual([]);
  });

  it("a saved duration limit counts booked minutes", async () => {
    await userLimit("cy", {}, { day: 60 });
    await bookOn({ username: "cy", slug: "other" }, MON("09:00"));
    expect((await personalSlots("cy", "own")).length).toBeGreaterThan(0);
    await bookOn({ username: "cy", slug: "other" }, MON("10:00"), 2);
    expect(await personalSlots("cy", "own")).toEqual([]);
  });

  it("the team's saved limit applies to team slots", async () => {
    const rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr" }));
    await setHosts(db, who("ada"), teamId, rr, rrHosts(["cy"]));
    await updateTeamLimits(db, who("bob"), teamId, { bookingLimits: { day: 1 }, durationLimits: {} });
    const t = await target({ team: "acme", slug: "rr" });
    const slots = () => getTeamSlots(db, { eventType: t.eventType, hosts: t.hosts!, durationMin: 30, window: MONDAY, now: NOW });
    expect((await slots()).length).toBeGreaterThan(0);
    await bookOn({ team: "acme", slug: "rr" }, MON("09:00"));
    expect(await slots()).toEqual([]);
  });

  it("a team update without limits leaves the saved ones alone", async () => {
    await updateTeam(db, who("ada"), teamId, acme({ bookingLimits: { week: 3 }, durationLimits: { week: 90 } }));
    await updateTeam(db, who("ada"), teamId, acme({ name: "Acme 2" }));
    const [row] = await db.select().from(team).where(eq(team.id, teamId));
    expect([row.name, row.bookingLimits, row.durationLimits]).toEqual(["Acme 2", { week: 3 }, { week: 90 }]);
  });

  it("explain reports the scope that removed a slot", async () => {
    const rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr" }));
    await setHosts(db, who("ada"), teamId, rr, rrHosts(["cy"]));
    await userLimit("cy", { day: 1 });
    await bookOn({ username: "cy", slug: "other" }, MON("09:00"));
    const own = await target({ username: "cy", slug: "own" });
    const user = await explainDay(db, { host: own.host, eventType: own.eventType, date: "2026-10-05", now: NOW });
    expect(user.slots.find((s) => s.start === MON("10:00"))).toMatchObject({ status: "limit_reached", source: "user" });

    await userLimit("cy", {});
    await updateTeamLimits(db, who("bob"), teamId, { bookingLimits: { day: 1 }, durationLimits: {} });
    await bookOn({ team: "acme", slug: "rr" }, MON("11:00"), 2);
    const t = await target({ team: "acme", slug: "rr" });
    const out = await explainDay(db, { host: own.host, eventType: t.eventType, date: "2026-10-05", now: NOW });
    expect(out.slots.find((s) => s.start === MON("10:00"))).toMatchObject({ status: "limit_reached", source: "team" });
  });
});

describe("limits under the booking lock (TEAM-017)", () => {
  it("a round-robin host at their cap drops out and the other host gets the booking", async () => {
    const rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr" }));
    await setHosts(db, who("ada"), teamId, rr, rrHosts(["cy", "dee"])); // cy has the higher priority
    await userLimit("cy", { day: 1 });
    await bookOn({ username: "cy", slug: "own" }, MON("09:00"));
    const created = await bookOn({ team: "acme", slug: "rr" }, MON("10:00"), 2);
    expect(created.booking.organizerId).toBe("dee");
  });

  it("two parallel bookings for a host with one booking left give exactly one success", async () => {
    await userLimit("cy", { day: 2 });
    await bookOn({ username: "cy", slug: "own" }, MON("09:00"));
    const results = await Promise.allSettled([bookOn({ username: "cy", slug: "other" }, MON("10:00"), 2), bookOn({ username: "cy", slug: "other" }, MON("11:00"), 3)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.select().from(booking)).toHaveLength(2);
  });
});

describe("replacement hosts respect limits (TEAM-017)", () => {
  async function setup() {
    const rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr" }));
    await setHosts(db, who("ada"), teamId, rr, rrHosts(["cy", "dee"]));
    await createEventType(db, "dee", form({ title: "Own", slug: "own" }));
    const b = (await bookOn({ team: "acme", slug: "rr" }, MON("09:00"))).booking;
    expect(b.organizerId).toBe("cy");
    await bookOn({ username: "dee", slug: "own" }, MON("10:00"), 2);
    await userLimit("dee", { day: 1 });
    return b;
  }

  it("reassignBooking does not hand a booking to a host at their cap", async () => {
    const b = await setup();
    await expect(reassignBooking(db, { actorId: who("ada"), bookingId: b.id, now: NOW }, hooks)).rejects.toBeInstanceOf(
      ReassignError,
    );
    await expect(
      reassignBooking(db, { actorId: who("ada"), bookingId: b.id, toUserId: "dee", now: NOW }, hooks),
    ).rejects.toMatchObject({ code: "HOST_BUSY" });
  });

  it("member removal does not hand a booking to a host at their cap", async () => {
    const b = await setup();
    await removeMember(db, { actorId: who("ada"), teamId, userId: "cy", futureBookings: "reassign", now: NOW }, hooks);
    const [row] = await db.select().from(booking).where(eq(booking.id, b.id));
    expect(row.organizerId).not.toBe("dee");
  });
});
