import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking } from "@/db/schema";
import { loadHostInput } from "@/features/bookings/server/host-data";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createEventType } from "@/features/event-types/server/service";
import { scheduleForEventType, toScheduleInput } from "@/features/schedules/server/service";
import { createTeamEventType, setHosts, setManaged } from "@/features/teams/server/event-types";
import { computeSlots } from "@/lib/availability/slots";
import type { EventTypeInput } from "@/lib/availability/types";
import { testDatabase } from "./helpers";
import { booker, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const ENGINE_EVENT: EventTypeInput = {
  durationMin: 30,
  bufferBeforeMin: 0,
  bufferAfterMin: 0,
  minNoticeMin: 0,
  horizon: { type: "unlimited" },
};
const MONDAY = { start: Date.parse("2026-10-05T00:00:00Z"), end: Date.parse("2026-10-06T00:00:00Z") };
const TUESDAY = { start: Date.parse("2026-10-06T00:00:00Z"), end: Date.parse("2026-10-07T00:00:00Z") };

let teamId: string;

async function bookOn(target: Parameters<typeof resolveBookingTarget>[1], start: number, n: number) {
  const t = (await resolveBookingTarget(db, target))!;
  const created = await createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW });
  return created.booking.uid;
}

async function load(hostId: string, scopes: Parameters<typeof loadHostInput>[1]["scopes"], window = MONDAY) {
  const sched = await scheduleForEventType(db, hostId, null);
  return loadHostInput(db, { hostId, schedule: toScheduleInput(sched!), window, now: NOW, scopes });
}

beforeEach(async () => {
  teamId = await managedWorld(db);
  const rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr" }));
  await setHosts(db, who("ada"), teamId, rr, {
    hosts: [{ userId: "cy", isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  const managed = await createTeamEventType(db, who("ada"), teamId, "managed", form({ slug: "managed" }));
  await setManaged(db, who("ada"), teamId, managed, { lockedFields: [], assignees: ["cy"], now: NOW });
  await createEventType(db, "cy", form({ title: "Own", slug: "own" }));
  await createEventType(db, "cy", form({ title: "Other", slug: "other" }));
});

describe("user and team limit scopes in the host loader (TEAM-017)", () => {
  it("a user scope holds every booking of the host across event types, and leaves no slot that day", async () => {
    const a = await bookOn({ username: "cy", slug: "own" }, MON("09:00"), 1);
    const b = await bookOn({ username: "cy", slug: "other" }, MON("10:00"), 2);
    const input = await load("cy", { user: { bookings: { day: 2 } } });
    expect(input.limitScopes).toHaveLength(1);
    expect(input.limitScopes![0]).toMatchObject({ scope: "user", limits: { bookings: { day: 2 } } });
    expect(input.limitScopes![0].bookings.map((x) => x.uid).toSorted()).toEqual([a, b].toSorted());
    expect(computeSlots(ENGINE_EVENT, input, { now: NOW, window: MONDAY }).slots).toEqual([]);
    const tuesday = await load("cy", { user: { bookings: { day: 2 } } }, TUESDAY);
    expect(computeSlots(ENGINE_EVENT, tuesday, { now: NOW, window: TUESDAY }).slots.length).toBeGreaterThan(0);
  });

  it("a team scope collects only bookings on the team's event types, managed copies included", async () => {
    await bookOn({ username: "cy", slug: "own" }, MON("09:00"), 1);
    const teamBooking = await bookOn({ team: "acme", slug: "rr" }, MON("10:00"), 2);
    const copy = await bookOn({ username: "cy", slug: "managed" }, MON("11:00"), 3);
    const input = await load("cy", { team: { id: teamId, minutes: { day: 600 } } });
    expect(input.limitScopes).toHaveLength(1);
    expect(input.limitScopes![0].scope).toBe("team");
    expect(input.limitScopes![0].bookings.map((x) => x.uid).toSorted()).toEqual([teamBooking, copy].toSorted());
  });

  it("cancelled bookings are not counted", async () => {
    const a = await bookOn({ username: "cy", slug: "own" }, MON("09:00"), 1);
    await bookOn({ username: "cy", slug: "other" }, MON("10:00"), 2);
    await db.update(booking).set({ status: "cancelled" }).where(eq(booking.uid, a));
    const input = await load("cy", { user: { bookings: { day: 2 } } });
    expect(input.limitScopes![0].bookings).toHaveLength(1);
    expect(computeSlots(ENGINE_EVENT, input, { now: NOW, window: MONDAY }).slots.length).toBeGreaterThan(0);
  });

  it("builds no scope without limits and none when scopes is omitted", async () => {
    await bookOn({ username: "cy", slug: "own" }, MON("09:00"), 1);
    expect((await load("cy", undefined)).limitScopes).toBeUndefined();
    expect((await load("cy", { user: {}, team: { id: teamId } })).limitScopes).toBeUndefined();
  });

  it("looks back over the widest active period", async () => {
    await bookOn({ username: "cy", slug: "own" }, Date.parse("2026-10-01T09:00:00Z"), 1); // Thursday of the previous week
    const week = await load("cy", { user: { bookings: { week: 5 } } });
    expect(week.limitScopes![0].bookings).toHaveLength(1);
    const day = await load("cy", { user: { bookings: { day: 5 } } });
    expect(day.limitScopes![0].bookings).toHaveLength(0);
  });
});
