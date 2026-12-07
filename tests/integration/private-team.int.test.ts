import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { teamAvailability } from "@/features/teams/server/availability";
import { createTeamEventType, listTeamEventTypes, setHosts } from "@/features/teams/server/event-types";
import { listMembers, updateTeam } from "@/features/teams/server/service";
import { testDatabase } from "./helpers";
import { code, form, MON, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

const host = (userId: string) => ({ userId, isFixed: true, weight: 100, priority: 2 });
const setPrivate = (actor: string, isPrivate: boolean) =>
  updateTeam(db, who(actor), teamId, { name: "Acme", slug: "acme", logoUrl: null, brandColor: null, isPrivate });

let teamId: string;
let etId: string;

beforeEach(async () => {
  teamId = await world(db);
  etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  await setHosts(db, who("ada"), teamId, etId, {
    hosts: [host("bob"), host("cy"), host("dee")],
    roundRobinWindowDays: 30,
    allowSelectiveHosts: true,
  });
});

describe("private teams (TEAM-021)", () => {
  it("lets an owner make the team private and refuses a member", async () => {
    expect(await code(setPrivate("cy", true))).toBe("FORBIDDEN");
    expect(await code(setPrivate("ada", true))).toBe("OK");
  });

  it("shows a member only themselves, and an admin everyone", async () => {
    await setPrivate("ada", true);
    expect((await listMembers(db, who("cy"), teamId)).map((m) => m.userId)).toEqual(["cy"]);
    expect(await listMembers(db, who("bob"), teamId)).toHaveLength(4);
  });

  it("gives a member one availability column", async () => {
    await setPrivate("ada", true);
    const window = { start: MON("00:00"), end: MON("23:59") };
    expect((await teamAvailability(db, who("cy"), teamId, window)).map((a) => a.userId)).toEqual(["cy"]);
    expect(await teamAvailability(db, who("bob"), teamId, window)).toHaveLength(4);
  });

  it("hides other hosts on event types", async () => {
    await setPrivate("ada", true);
    const [cyView] = await listTeamEventTypes(db, who("cy"), teamId);
    expect(cyView.hosts.map((h) => h.userId)).toEqual(["cy"]);
    expect(cyView.otherHostCount).toBe(2);
    expect(JSON.stringify(cyView)).not.toContain("bob@example.com");
    expect(JSON.stringify(cyView)).not.toContain("dee@example.com");
    const [bobView] = await listTeamEventTypes(db, who("bob"), teamId);
    expect(bobView.hosts.map((h) => h.userId).sort()).toEqual(["bob", "cy", "dee"]);
  });

  it("skips selective-host narrowing for a private team only", async () => {
    const coll = await createTeamEventType(db, who("ada"), teamId, "collective", form({ slug: "coll", title: "Coll" }));
    await setHosts(db, who("ada"), teamId, coll, {
      hosts: [host("cy"), host("dee")],
      roundRobinWindowDays: 30,
      allowSelectiveHosts: true,
    });
    expect(await resolveBookingTarget(db, { team: "acme", slug: "coll", hosts: ["nobody"] })).toBeNull();
    await setPrivate("ada", true);
    const t = await resolveBookingTarget(db, { team: "acme", slug: "coll", hosts: ["nobody"] });
    expect(t?.hosts?.map((h) => h.host.id)).toEqual(["cy", "dee"]);
  });

  it("restores the full list when turned off", async () => {
    await setPrivate("ada", true);
    await setPrivate("ada", false);
    expect(await listMembers(db, who("cy"), teamId)).toHaveLength(4);
    expect((await listTeamEventTypes(db, who("cy"), teamId))[0].hosts).toHaveLength(3);
  });
});
