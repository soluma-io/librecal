import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { booking, bookingHost, membership, team, webhook } from "@/db/schema";
import { createTeamEventType } from "@/features/teams/server/event-types";
import { loadMemberActivity, loadTeamCards } from "@/features/teams/server/overview";
import { inviteMember, listMyInvitations } from "@/features/teams/server/service";
import { loadTeamPage } from "@/app/(dashboard)/teams/[id]/load";
import { adminActor, code, form, manager, NOW, person, world } from "./team-fixtures";
import { testDatabase } from "./helpers";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const at = (iso: string) => Date.parse(iso);
// NOW is Thu 1 Oct 2026 08:00 UTC; the week runs Mon 28 Sep – Mon 5 Oct.
const WEEK = { start: at("2026-09-28T00:00:00Z"), end: at("2026-10-05T00:00:00Z") };
const TODAY = { start: at("2026-10-01T00:00:00Z"), end: at("2026-10-02T00:00:00Z") };

let teamId = "";
let bob: TeamActor;
let n = 0;

async function book(eventTypeId: string, hosts: string[], start: string, status: "accepted" | "pending" | "cancelled" = "accepted") {
  const id = `b${++n}`;
  const startAt = new Date(start);
  const endAt = new Date(startAt.getTime() + 30 * 60_000);
  await db.insert(booking).values({
    id,
    uid: `uid-${id}`,
    manageTokenHash: `hash-${id}`,
    icalUid: `ical-${id}`,
    eventTypeId,
    organizerId: hosts[0],
    status,
    title: "Intro",
    startAt,
    endAt,
    timeZone: "UTC",
  });
  await db.insert(bookingHost).values(hosts.map((userId) => ({ bookingId: id, userId, blockedStart: startAt, blockedEnd: endAt })));
}

beforeAll(async () => {
  // "ada" manages "acme"; "bob" is a server admin in it; "cy" and "dee" are members; "eve" is an outsider.
  teamId = await world(db);
  await manager(db, teamId, "ada");
  bob = await adminActor(db, "bob");
  const intro = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  await createTeamEventType(db, who("ada"), teamId, "collective", form({ title: "Panel", slug: "panel" }));
  await book(intro, ["cy"], "2026-10-01T09:00:00Z"); // today
  await book(intro, ["cy"], "2026-10-01T15:00:00Z"); // today
  await book(intro, ["dee"], "2026-09-29T10:00:00Z"); // earlier this week
  await book(intro, ["dee"], "2026-10-02T10:00:00Z", "pending"); // counts for the team card only
  await book(intro, ["cy"], "2026-10-01T11:00:00Z", "cancelled"); // counts nowhere
  await book(intro, ["cy"], "2026-10-06T09:00:00Z"); // next week
  await db.insert(webhook).values({ id: "wh1", ownerUserId: "ada", teamId, url: "https://example.com/hook", encryptedSecret: "x", triggers: ["BOOKING_CREATED"] });
  // A second team "eve" manages, with a booking, which must not leak into acme's numbers.
  await db.insert(team).values({ id: "other", name: "Other", slug: "other" });
  await db.insert(membership).values({ teamId: "other", userId: "eve", role: "member", isManager: true });
  const otherType = await createTeamEventType(db, who("eve"), "other", "collective", form({ slug: "other-intro" }));
  await book(otherType, ["eve"], "2026-10-01T09:00:00Z");
});

describe("loadTeamCards", () => {
  it("shows members, event types, this week's active bookings and, to an admin, webhooks per team", async () => {
    const cards = await loadTeamCards(db, bob, WEEK);
    expect(cards).toEqual([
      {
        id: teamId,
        name: "Acme",
        slug: "acme",
        logoUrl: null,
        role: "owner",
        isManager: false,
        memberNames: ["Ada", "Bob", "Cy", "Dee"],
        eventTypes: 2,
        weekBookings: 4,
        webhooks: 1,
      },
    ]);
  });

  it("hides the webhook count from managers and members", async () => {
    expect((await loadTeamCards(db, who("ada"), WEEK))[0]).toMatchObject({ isManager: true, webhooks: null, weekBookings: 4 });
    expect((await loadTeamCards(db, who("cy"), WEEK))[0]).toMatchObject({ role: "member", isManager: false, webhooks: null, weekBookings: 4 });
  });

  it("only returns the viewer's own teams", async () => {
    expect((await loadTeamCards(db, who("eve"), WEEK)).map((c) => [c.name, c.weekBookings])).toEqual([["Other", 1]]);
  });
});

describe("loadMemberActivity", () => {
  it("counts each member's accepted bookings today and this week", async () => {
    const rows = await loadMemberActivity(db, who("ada"), teamId, { today: TODAY, week: WEEK });
    expect(rows.map((r) => [r.name, r.isManager, r.today, r.week])).toEqual([
      ["Ada", true, 0, 0],
      ["Bob", false, 0, 0],
      ["Cy", false, 2, 2],
      ["Dee", false, 0, 1],
    ]);
    expect(rows[2].email).toBe("cy@example.com");
  });

  it("is for admins and managers only; outsiders get NOT_FOUND", async () => {
    expect(await code(loadMemberActivity(db, who("cy"), teamId, { today: TODAY, week: WEEK }))).toBe("FORBIDDEN");
    expect(await code(loadMemberActivity(db, who("eve"), teamId, { today: TODAY, week: WEEK }))).toBe("NOT_FOUND");
  });
});

describe("listMyInvitations", () => {
  it("includes who sent the invitation", async () => {
    await inviteMember(db, bob, teamId, { email: "zed@example.com", role: "member" }, NOW);
    const invitations = await listMyInvitations(db, { id: "zed", email: "zed@example.com", emailVerified: true }, NOW);
    expect(invitations).toMatchObject([{ teamName: "Acme", role: "member", inviterName: "Bob" }]);
  });
});

describe("loadTeamPage", () => {
  it("is a 404 for someone not in the team, and for a team that does not exist", async () => {
    expect(await code(loadTeamPage(db, who("eve"), teamId))).toBe("NOT_FOUND");
    expect(await code(loadTeamPage(db, who("ada"), "no-such-team"))).toBe("NOT_FOUND");
  });

  it("refuses a team member who does not manage it (FORBIDDEN, drawn as the 404 page)", async () => {
    expect(await code(loadTeamPage(db, who("cy"), teamId))).toBe("FORBIDDEN");
  });

  it("opens for one of the team's managers, as a manager", async () => {
    await manager(db, teamId, "dee");
    const { team, viewer } = await loadTeamPage(db, who("dee"), teamId);
    expect(team).toMatchObject({ id: teamId, name: "Acme", slug: "acme" });
    expect(viewer).toEqual({ admin: false, manager: true, inTeam: true });
  });

  it("opens for an admin in the team as an admin", async () => {
    expect((await loadTeamPage(db, bob, teamId)).viewer).toEqual({ admin: true, manager: false, inTeam: true });
  });

  it("opens for an admin who is not in the team, who then sees Add me", async () => {
    await person(db, "max", "Max");
    const { viewer } = await loadTeamPage(db, await adminActor(db, "max"), teamId);
    expect(viewer).toEqual({ admin: true, manager: false, inTeam: false });
    expect(await code(loadTeamPage(db, { id: "max", role: "admin" }, "no-such-team"))).toBe("NOT_FOUND");
  });

  it("does not open for an app acting for an admin who is not in the team", async () => {
    expect(await code(loadTeamPage(db, { id: "max", role: "admin", viaApp: true }, teamId))).toBe("NOT_FOUND");
  });
});
