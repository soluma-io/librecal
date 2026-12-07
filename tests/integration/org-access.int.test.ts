import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { membership } from "@/db/schema";
import { requireMembership, requireTeam, type TeamActor } from "@/features/teams/server/access";
import { createTeam } from "@/features/teams/server/service";
import { testDatabase } from "./helpers";
import { adminActor, code, manager, world } from "./team-fixtures";

/** The organization access seam: admins pass both needs, managers pass `manage` on their own team only. */

const { db, close } = testDatabase();
afterAll(close);

let teamId: string;
let otherTeamId: string;
const member = (id: string): TeamActor => ({ id, role: "user" });

beforeEach(async () => {
  teamId = await world(db);
  otherTeamId = await createTeam(db, "eve", { name: "Other", slug: "other", logoUrl: null, brandColor: null });
});

describe("requireTeam", () => {
  it("lets an admin pass both needs without being in the team", async () => {
    const root = await adminActor(db, "eve");
    expect(await code(requireTeam(db, root, teamId, "admin"))).toBe("OK");
    expect(await code(requireTeam(db, root, teamId, "manage"))).toBe("OK");
  });

  it("gives an admin NOT_FOUND for a team that does not exist", async () => {
    const root = await adminActor(db, "eve");
    expect(await code(requireTeam(db, root, "nope", "admin"))).toBe("NOT_FOUND");
  });

  it("lets a manager pass manage on their team only, and never admin", async () => {
    await manager(db, teamId, "cy");
    expect(await code(requireTeam(db, member("cy"), teamId, "manage"))).toBe("OK");
    expect(await code(requireTeam(db, member("cy"), teamId, "admin"))).toBe("FORBIDDEN");
    expect(await code(requireTeam(db, member("cy"), otherTeamId, "manage"))).toBe("NOT_FOUND");
  });

  it("treats a manager of one team as a plain member of another they belong to", async () => {
    await manager(db, teamId, "cy");
    await manager(db, otherTeamId, "dee");
    expect(await code(requireTeam(db, member("dee"), teamId, "manage"))).toBe("FORBIDDEN");
  });

  it("gives a member FORBIDDEN and an outsider NOT_FOUND", async () => {
    expect(await code(requireTeam(db, member("cy"), teamId, "manage"))).toBe("FORBIDDEN");
    expect(await code(requireTeam(db, member("cy"), teamId, "admin"))).toBe("FORBIDDEN");
    expect(await code(requireTeam(db, member("zed"), teamId, "manage"))).toBe("NOT_FOUND");
  });

  it("treats an admin who came through an app as a member who manages the teams they manage", async () => {
    const root = { ...(await adminActor(db, "bob")), viaApp: true };
    await db.delete(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, "bob")));
    expect(await code(requireTeam(db, root, teamId, "manage"))).toBe("NOT_FOUND");
    await manager(db, teamId, "bob");
    expect(await code(requireTeam(db, root, teamId, "manage"))).toBe("OK");
    expect(await code(requireTeam(db, root, teamId, "admin"))).toBe("FORBIDDEN");
  });
});

describe("requireMembership", () => {
  it("passes people in the team and gives everyone else NOT_FOUND, admins included", async () => {
    expect(await code(requireMembership(db, "cy", teamId))).toBe("OK");
    expect(await code(requireMembership(db, "zed", teamId))).toBe("NOT_FOUND");
    await adminActor(db, "eve");
    expect(await code(requireMembership(db, "eve", teamId))).toBe("NOT_FOUND");
  });
});
