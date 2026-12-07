import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking } from "@/db/schema";
import { listApiBookings } from "@/features/api/server/bookings";
import { BookingFailure } from "@/features/bookings/server/core";
import { cancelByTeamAdmin, createBooking, listHostBookings } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { countTeamBookings, handleTeamBookings, listTeamBookings } from "@/features/bookings/server/team-list";
import { createEventType } from "@/features/event-types/server/service";
import { createTeamEventType, setHosts, setManaged } from "@/features/teams/server/event-types";
import { createTeam } from "@/features/teams/server/service";
import { authenticate, resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, booker, code, form, manager, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

const ADMINS = new Set(["ada"]);
/** The person acting, as a signed-in session would carry them (the server admins among them as admins). */
const who = (id: string): TeamActor => ({ id, role: ADMINS.has(id) ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

let teamId: string;
let ids: Record<string, string>;

async function bookOn(target: Parameters<typeof resolveBookingTarget>[1], start: number, n: number) {
  const t = (await resolveBookingTarget(db, target))!;
  const created = await createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW });
  return created.booking.id;
}

/** "ada" is a server admin outside the team, "bob" its manager, "cy" and "dee" members. */
beforeEach(async () => {
  teamId = await world(db);
  await adminActor(db, "ada");
  await manager(db, teamId, "bob");
  const rrCy = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr-cy" }));
  await setHosts(db, who("ada"), teamId, rrCy, {
    hosts: [{ userId: "cy", isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  const rrDee = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr-dee" }));
  await setHosts(db, who("ada"), teamId, rrDee, {
    hosts: [{ userId: "dee", isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  const managed = await createTeamEventType(db, who("ada"), teamId, "managed", form({ slug: "managed" }));
  await setManaged(db, who("ada"), teamId, managed, { lockedFields: [], assignees: ["cy"], now: NOW });
  await createEventType(db, "cy", form({ title: "Own", slug: "own" }));
  ids = {
    cy: await bookOn({ team: "acme", slug: "rr-cy" }, MON("09:00"), 1),
    dee: await bookOn({ team: "acme", slug: "rr-dee" }, MON("10:00"), 2),
    managed: await bookOn({ username: "cy", slug: "managed" }, MON("11:00"), 3),
    personal: await bookOn({ username: "cy", slug: "own" }, MON("12:00"), 4),
  };
});

const list = (actor: string, memberId?: string) =>
  listTeamBookings(db, who(actor), teamId, { tab: "upcoming", now: NOW, memberId });

describe("team bookings for managers and admins (TEAM-013)", () => {
  it("shows a manager every team booking, managed copies included, but not a member's personal one", async () => {
    const rows = await list("bob");
    expect(rows.map((r) => r.id).toSorted()).toEqual([ids.cy, ids.dee, ids.managed].toSorted());
    expect(rows.find((r) => r.id === ids.dee)).toMatchObject({ organizerName: "Dee" });
    expect(rows.map((r) => r.id)).not.toContain(ids.personal);
    // An admin who has not joined the team reads them too.
    expect((await list("ada")).length).toBe(3);
  });

  it("narrows to one member's bookings", async () => {
    expect((await list("bob", "cy")).map((r) => r.id).toSorted()).toEqual([ids.cy, ids.managed].toSorted());
    expect((await list("bob", "dee")).map((r) => r.id)).toEqual([ids.dee]);
  });

  it("counts the same way", async () => {
    expect(await countTeamBookings(db, who("bob"), teamId, { now: NOW })).toEqual({ upcoming: 3, unconfirmed: 0 });
    expect(await countTeamBookings(db, who("bob"), teamId, { now: NOW, memberId: "dee" })).toEqual({
      upcoming: 1,
      unconfirmed: 0,
    });
  });

  it("keeps members out and hides the team from outsiders", async () => {
    expect(await code(list("cy"))).toBe("FORBIDDEN");
    expect(await code(list("eve"))).toBe("NOT_FOUND");
    expect(await code(countTeamBookings(db, who("cy"), teamId, { now: NOW }))).toBe("FORBIDDEN");
  });

  it("does not show another team's bookings", async () => {
    const other = await createTeam(db, "ada", { name: "Other", slug: "other", logoUrl: null, brandColor: null });
    expect(await listTeamBookings(db, who("ada"), other, { tab: "upcoming", now: NOW })).toEqual([]);
  });

  it("leaves the host's own list unchanged", async () => {
    const rows = await listHostBookings(db, "cy", { tab: "upcoming", now: NOW });
    expect(rows.length).toBe(3);
    expect(rows[0]).toHaveProperty("questionLabels");
    expect(rows[0]).not.toHaveProperty("organizerName");
  });
});

describe("cancelling as a team manager or admin", () => {
  const cancel = (actorId: string, bookingId: string) =>
    cancelByTeamAdmin(db, { actorId: who(actorId), teamId, bookingId, reason: "Out sick", now: NOW });

  it("cancels a member's team booking as the host", async () => {
    const result = await cancel("bob", ids.cy);
    expect(result.booking).toMatchObject({ status: "cancelled", cancelledBy: "host", cancellationReason: "Out sick" });
    const [row] = await db.select().from(booking).where(eq(booking.id, ids.managed));
    expect(row.status).toBe("accepted");
    expect((await cancel("bob", ids.managed)).booking.status).toBe("cancelled");
    expect((await cancel("ada", ids.dee)).booking.status).toBe("cancelled");
  });

  it("cannot cancel a personal booking, and members and outsiders cannot cancel", async () => {
    await expect(cancel("bob", ids.personal)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(cancel("bob", ids.personal)).rejects.toBeInstanceOf(BookingFailure);
    expect(await code(cancel("cy", ids.dee))).toBe("FORBIDDEN");
    expect(await code(cancel("eve", ids.dee))).toBe("NOT_FOUND");
    const [row] = await db.select().from(booking).where(eq(booking.id, ids.dee));
    expect(row.status).toBe("accepted");
  });
});

describe("GET /api/v1/teams/{id}/bookings", () => {
  const ctx = { appUrl: "https://cal.test", meetingServerName: null, now: NOW };
  async function get(userId: string, query: string, scopes = ["teams:read"]) {
    resetApiRates();
    const key = await apiAuth(db, userId, scopes);
    const request = new Request(`https://cal.test/api/v1/teams/${teamId}/bookings?${query}`, { headers: key });
    const caller = await authenticate(request, "teams:read", db, NOW);
    if (caller instanceof Response) return caller;
    return handleTeamBookings(request, db, caller, teamId, ctx);
  }

  it("lists the team's bookings for a manager, filtered by member", async () => {
    const res = await get("bob", "status=accepted&member=cy");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.meta.nextCursor).toBeNull();
  });

  it("pages with a cursor", async () => {
    const first = await (await get("bob", "limit=2")).json();
    expect(first.data).toHaveLength(2);
    expect(first.meta.nextCursor).toBeTruthy();
    const second = await (await get("bob", `limit=2&cursor=${first.meta.nextCursor}`)).json();
    expect(second.data).toHaveLength(1);
    expect(second.meta.nextCursor).toBeNull();
    const uids = [...first.data, ...second.data].map((b: { uid: string }) => b.uid);
    expect(new Set(uids).size).toBe(3);
  });

  it("refuses members, outsiders, keys without the scope and bad queries", async () => {
    expect((await get("cy", "")).status).toBe(403);
    expect((await get("eve", "")).status).toBe(404);
    // Through the API nobody acts as an admin: one who is not in the team doesn't see it.
    expect((await get("ada", "")).status).toBe(404);
    expect((await get("bob", "", ["bookings:read"])).status).toBe(403);
    expect((await get("bob", "limit=0")).status).toBe(400);
    expect((await get("bob", "cursor=nope")).status).toBe(400);
  });

  it("leaves the personal API list alone", async () => {
    const page = await listApiBookings(db, "bob", { limit: 50 }, ctx);
    expect(page?.bookings).toEqual([]);
  });
});
