import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { attendee, booking, eventType, payment } from "@/db/schema";
import { loadBookingsView } from "@/features/bookings/server/bookings-view";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { listTeamBookings, setTeamNoShow } from "@/features/bookings/server/team-list";
import { createEventType } from "@/features/event-types/server/service";
import type { TeamActor } from "@/features/teams/server/access";
import { createTeam } from "@/features/teams/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { adminActor, booker, code, form, manager, MON, NOW, world } from "./team-fixtures";

/** The Bookings page's team view: Filter > Team lists every host's bookings of a team the person runs. */

const { db, close } = testDatabase();
afterAll(close);

/** People as their session carries them: "ada" is a server admin, the others members. */
const PEOPLE = { ada: { id: "ada", role: "admin" }, bob: { id: "bob", role: "user" }, cy: { id: "cy", role: "user" }, eve: { id: "eve", role: "user" } };
const who = (id: keyof typeof PEOPLE): TeamActor => ({ id, role: PEOPLE[id].role === "admin" ? "admin" : "user" });

let teamId: string;
let otherTeam: string;
let ids: Record<"cy" | "dee" | "personal", string>;

async function bookOn(target: Parameters<typeof resolveBookingTarget>[1], start: number, n: number) {
  const t = (await resolveBookingTarget(db, target))!;
  const created = await createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW });
  return created.booking.id;
}

/** Team "acme": "bob" manages it, "cy" and "dee" are members and host its round robins; "ada", an admin, is not in it. */
beforeEach(async () => {
  teamId = await world(db);
  await adminActor(db, "ada");
  await manager(db, teamId, "bob");
  otherTeam = await createTeam(db, "ada", { name: "Beta", slug: "beta", logoUrl: null, brandColor: null });
  for (const host of ["cy", "dee"]) {
    const et = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: `rr-${host}` }));
    await setHosts(db, who("ada"), teamId, et, { hosts: [{ userId: host, isFixed: false, weight: 100, priority: 2 }], roundRobinWindowDays: 30 });
  }
  await createEventType(db, "cy", form({ title: "Own", slug: "own" }));
  ids = {
    cy: await bookOn({ team: "acme", slug: "rr-cy" }, MON("09:00"), 1),
    dee: await bookOn({ team: "acme", slug: "rr-dee" }, MON("10:00"), 2),
    personal: await bookOn({ username: "cy", slug: "own" }, MON("12:00"), 3),
  };
});

const view = (person: keyof typeof PEOPLE, team?: string) => loadBookingsView(db, PEOPLE[person], { tab: "upcoming", team, now: NOW });

describe("the Bookings page's Team filter", () => {
  it("offers an admin every team, with every host, though she is in none", async () => {
    expect((await view("ada")).teams).toEqual([
      { id: teamId, name: "Acme", allHosts: true },
      { id: otherTeam, name: "Beta", allHosts: true },
    ]);
  });

  it("offers a manager and a member the teams they are in, all hosts only where they manage", async () => {
    expect((await view("bob")).teams).toEqual([{ id: teamId, name: "Acme", allHosts: true }]);
    expect((await view("cy")).teams).toEqual([{ id: teamId, name: "Acme", allHosts: false }]);
    expect((await view("eve")).teams).toEqual([]);
  });
});

describe("a team's bookings in Bookings", () => {
  it("shows an admin who is not in the team every host's bookings, each naming its host, with the team's counts", async () => {
    const result = await view("ada", teamId);
    expect(result.allHosts).toBe(true);
    expect(result.bookings.map((b) => b.id)).toEqual([ids.cy, ids.dee]);
    expect(result.bookings.map((b) => ("hosts" in b ? b.hosts.map((h) => h.name) : null))).toEqual([["Cy"], ["Dee"]]);
    expect(result.counts).toEqual({ upcoming: 2, unconfirmed: 0 });
    // The filter's event types are the team's, so narrowing by one matches its bookings.
    expect(result.eventTypes.map((et) => et.title)).toEqual(["Intro", "Intro"]);
  });

  it("offers reassigning only where another team member hosts the round robin", async () => {
    const canReassign = async () => Object.fromEntries((await view("bob", teamId)).bookings.map((b) => [b.id, "canReassign" in b && b.canReassign]));
    expect(await canReassign()).toEqual({ [ids.cy]: false, [ids.dee]: false });
    const [rr] = await db.select({ id: eventType.id }).from(eventType).where(eq(eventType.slug, "rr-cy"));
    await setHosts(db, who("ada"), teamId, rr.id, {
      hosts: [
        { userId: "cy", isFixed: false, weight: 100, priority: 2 },
        { userId: "dee", isFixed: false, weight: 100, priority: 2 },
      ],
      roundRobinWindowDays: 30,
    });
    expect(await canReassign()).toEqual({ [ids.cy]: true, [ids.dee]: false });
  });

  it("lists a booking still awaiting payment under Upcoming with its payment, never to be reassigned (PAY-003)", async () => {
    const [rr] = await db.select({ id: eventType.id }).from(eventType).where(eq(eventType.slug, "rr-cy"));
    await setHosts(db, who("ada"), teamId, rr.id, {
      hosts: [
        { userId: "cy", isFixed: false, weight: 100, priority: 2 },
        { userId: "dee", isFixed: false, weight: 100, priority: 2 },
      ],
      roundRobinWindowDays: 30,
    });
    await db.update(booking).set({ status: "awaiting_payment" }).where(eq(booking.id, ids.cy));
    await db.insert(payment).values({ id: "pay-cy", bookingId: ids.cy, provider: "stripe", amount: 5000, currency: "EUR", holdUntil: new Date(NOW + 15 * 60_000) });
    const result = await view("bob", teamId);
    expect(result.bookings.map((b) => [b.id, b.status])).toEqual([
      [ids.cy, "awaiting_payment"],
      [ids.dee, "accepted"],
    ]);
    const unpaid = result.bookings[0];
    expect(unpaid.payment).toMatchObject({ status: "pending", amount: 5000 });
    expect("canReassign" in unpaid && unpaid.canReassign).toBe(false);
    expect(result.counts).toEqual({ upcoming: 2, unconfirmed: 0 });
    // The host's own list shows it too.
    expect((await view("cy")).bookings.map((b) => [b.id, b.status])).toEqual([
      [ids.cy, "awaiting_payment"],
      [ids.personal, "accepted"],
    ]);
  });

  it("ignores an event type the view does not offer instead of matching nothing", async () => {
    const [own] = await db.select({ id: eventType.id }).from(eventType).where(eq(eventType.slug, "own"));
    const result = await loadBookingsView(db, PEOPLE.cy, { tab: "upcoming", eventTypeId: own.id, now: NOW });
    expect(result.eventTypeId).toBe(own.id);
    expect(result.bookings.map((b) => b.id)).toEqual([ids.personal]);
    const team = await loadBookingsView(db, PEOPLE.ada, { tab: "upcoming", team: teamId, eventTypeId: own.id, now: NOW });
    expect(team.eventTypeId).toBeUndefined();
    expect(team.bookings.map((b) => b.id)).toEqual([ids.cy, ids.dee]);
  });

  it("offers in a person's own view their personal types and the team types they host, and narrows by one", async () => {
    const [rrCy] = await db.select({ id: eventType.id }).from(eventType).where(eq(eventType.slug, "rr-cy"));
    const result = await loadBookingsView(db, PEOPLE.cy, { tab: "upcoming", eventTypeId: rrCy.id, now: NOW });
    expect(result.eventTypes.map((et) => et.title)).toEqual(["Own", "Intro"]);
    expect(result.eventTypeId).toBe(rrCy.id);
    expect(result.bookings.map((b) => b.id)).toEqual([ids.cy]);
    // A team type someone else hosts is not offered to a member, and so does not narrow.
    const [rrDee] = await db.select({ id: eventType.id }).from(eventType).where(eq(eventType.slug, "rr-dee"));
    expect((await loadBookingsView(db, PEOPLE.cy, { tab: "upcoming", eventTypeId: rrDee.id, now: NOW })).eventTypeId).toBeUndefined();
  });

  it("shows the team's manager every host's bookings, though they host none", async () => {
    const result = await view("bob", teamId);
    expect(result.allHosts).toBe(true);
    expect(result.bookings.map((b) => b.id)).toEqual([ids.cy, ids.dee]);
    expect(result.counts).toEqual({ upcoming: 2, unconfirmed: 0 });
  });

  it("shows a plain member only the bookings they host in the team, and their own counts", async () => {
    const result = await view("cy", teamId);
    expect(result.allHosts).toBe(false);
    expect(result.bookings.map((b) => b.id)).toEqual([ids.cy]);
    expect(result.bookings.every((b) => !("hosts" in b))).toBe(true);
    // The tabs count the member's whole lists, their personal booking included, as without the filter.
    expect(result.counts).toEqual({ upcoming: 2, unconfirmed: 0 });
  });

  it("shows someone outside the team nothing of it", async () => {
    const result = await view("eve", teamId);
    expect(result).toMatchObject({ allHosts: false, bookings: [], counts: { upcoming: 0, unconfirmed: 0 } });
  });

  it("without a team, lists only the person's own bookings, an admin's and a manager's too", async () => {
    expect((await view("ada")).bookings).toEqual([]);
    expect((await view("bob")).bookings).toEqual([]);
    expect((await view("cy")).bookings.map((b) => b.id)).toEqual([ids.cy, ids.personal]);
  });

  it("is the signed-in person acting for themselves: an app never matters to it", async () => {
    // The same admin through an app gets no admin rights, so the service refuses her; the page never goes through one.
    expect(await code(listTeamBookings(db, { ...who("ada"), viaApp: true }, teamId, { tab: "upcoming", now: NOW }))).toBe("NOT_FOUND");
    expect((await view("ada", teamId)).allHosts).toBe(true);
  });
});

describe("no-show marks through the team", () => {
  const after = MON("12:00");

  it("lets the manager mark another host's past booking, and refuses a plain member", async () => {
    expect(await code(setTeamNoShow(db, { actor: who("cy"), teamId, bookingId: ids.dee, target: "host", noShow: true, now: after }))).toBe("FORBIDDEN");
    await setTeamNoShow(db, { actor: who("bob"), teamId, bookingId: ids.dee, target: "host", noShow: true, now: after });
    const [attendeeRow] = await db.select().from(attendee).where(eq(attendee.bookingId, ids.dee));
    await setTeamNoShow(db, { actor: who("ada"), teamId, bookingId: ids.dee, target: { attendeeId: attendeeRow.id }, noShow: true, now: after });
    const [row] = await db.select().from(booking).where(eq(booking.id, ids.dee));
    expect(row.hostNoShow).toBe(true);
    expect((await db.select().from(attendee).where(eq(attendee.id, attendeeRow.id)))[0].noShow).toBe(true);
  });

  it("does not reach a booking outside the team", async () => {
    expect(await code(setTeamNoShow(db, { actor: who("bob"), teamId, bookingId: ids.personal, target: "host", noShow: true, now: after }))).toBe("NOT_FOUND");
  });
});
