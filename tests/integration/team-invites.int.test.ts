import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eventTypeHost, membership, rateLimit, teamInvitation, teamInviteLink, user } from "@/db/schema";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { createTeam } from "@/features/teams/server/service";
import { createInviteLink, importInvitesCsv, joinByLink, listInviteLinks, revokeInviteLink } from "@/features/teams/server/invites";
import { createCipher } from "@/lib/crypto/encryption";
import { testDatabase } from "./helpers";
import { adminActor, code, form, manager, NOW, person, world as makeWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

const ADMINS = new Set(["bob"]);
/** The person acting, as a signed-in session would carry them (the server admins among them as admins). */
const who = (id: string): TeamActor => ({ id, role: ADMINS.has(id) ? "admin" : "user" });

const { db, close } = testDatabase();
afterAll(close);

const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });
const APP = "http://localhost:3000";
const DAY = 86_400_000;
const tokenOf = (url: string) => url.split("/join/")[1];
const joiner = async (id: string) => {
  const [row] = await db.select({ id: user.id, emailVerified: user.emailVerified }).from(user).where(eq(user.id, id));
  return row;
};
/** "bob" is a server admin (and in the team), "dee" the team's manager, "cy" a member, "eve" an outsider. */
async function world() {
  const teamId = await makeWorld(db);
  await adminActor(db, "bob");
  await manager(db, teamId, "dee");
  return teamId;
}
const bulkCount = async (actor: string) => (await db.select().from(rateLimit).where(eq(rateLimit.key, `team-invite-bulk:${actor}`)))[0]?.count ?? 0;

describe("invites from a CSV file (TEAM-019)", () => {
  let teamId: string;
  beforeEach(async () => {
    teamId = await world();
  });

  it("invites each valid row and counts them against the bulk limit", async () => {
    const out = await importInvitesCsv(
      db,
      who("bob"),
      teamId,
      "email,role\nn1@example.com,member\nn2@example.com,admin\nn3@example.com\n",
      NOW,
    );
    expect(out.invited.map((i) => i.email)).toEqual(["n1@example.com", "n2@example.com", "n3@example.com"]);
    expect(out.failed).toEqual([]);
    const rows = await db.select().from(teamInvitation).where(eq(teamInvitation.teamId, teamId));
    expect(rows.map((r) => r.email).sort()).toEqual(["n1@example.com", "n2@example.com", "n3@example.com"]);
    expect(await bulkCount("bob")).toBe(3);
  });

  it("stops inviting at 100 rows an hour per admin", async () => {
    await db.insert(rateLimit).values({ id: "rl", key: "team-invite-bulk:bob", count: 99, lastRequest: NOW });
    const out = await importInvitesCsv(
      db,
      who("bob"),
      teamId,
      "email\nn1@example.com\nn2@example.com\nn3@example.com\n",
      NOW,
    );
    expect(out.invited).toHaveLength(1);
    expect(out.failed.map((f) => f.message)).toEqual(["Too many invitations, try again later", "Too many invitations, try again later"]);
    expect(await db.$count(teamInvitation, eq(teamInvitation.teamId, teamId))).toBe(1);
  });

  it("is for admins, not managers; a role column changes nothing", async () => {
    expect(await code(importInvitesCsv(db, who("cy"), teamId, "email\nn1@example.com\n", NOW))).toBe("FORBIDDEN");
    expect(await code(importInvitesCsv(db, who("dee"), teamId, "email\nn1@example.com\n", NOW))).toBe("FORBIDDEN");
    expect(await code(importInvitesCsv(db, who("eve"), teamId, "email\nn1@example.com\n", NOW))).toBe("NOT_FOUND");
    const out = await importInvitesCsv(
      db,
      who("bob"),
      teamId,
      "email,role\nn1@example.com,owner\nn2@example.com,member\n",
      NOW,
    );
    expect(out.invited.map((i) => i.email)).toEqual(["n1@example.com", "n2@example.com"]);
    expect(out.failed).toEqual([]);
  });

  it("fails rows for current members and past the pending cap", async () => {
    const out = await importInvitesCsv(db, who("bob"), teamId, "email\ncy@example.com\nn1@example.com\n", NOW);
    expect(out.failed).toEqual([{ line: 2, email: "cy@example.com", message: "Already a member" }]);
    await db.delete(teamInvitation);
    await db.insert(teamInvitation).values(
      Array.from({ length: 98 }, (_, i) => ({ id: `p${i}`, teamId, email: `p${i}@example.com`, role: "member" as const, invitedBy: "ada", expiresAt: new Date(NOW + DAY) })),
      );
    const capped = await importInvitesCsv(
      db,
      who("bob"),
      teamId,
      "email\na@example.com\nb@example.com\nc@example.com\n",
      NOW,
    );
    expect(capped.invited).toHaveLength(2);
    expect(capped.failed.map((f) => f.message)).toEqual(["Too many pending invitations"]);
  });

  it("reports unreadable lines without inviting anyone else's mistakes", async () => {
    const out = await importInvitesCsv(db, who("bob"), teamId, "email,role\nbad,member\nok@example.com,member\n", NOW);
    expect(out.invited.map((i) => i.email)).toEqual(["ok@example.com"]);
    expect(out.failed).toEqual([{ line: 2, message: "Not a valid email address." }]);
  });
});

describe("team invite links (TEAM-019)", () => {
  let teamId: string;
  beforeEach(async () => {
    teamId = await world();
  });

  const link = (actor = "bob", over: Partial<Parameters<typeof createInviteLink>[4]> = {}) =>
    createInviteLink(db, cipher, who(actor), teamId, { expiresInDays: 7, maxUses: null, ...over }, NOW, APP);

  it("lets a verified person join once a one-use link is used, as a host of assign-all types", async () => {
    const et = await createTeamEventType(db, who("dee"), teamId, "collective", form());
    await setHosts(db, who("dee"), teamId, et, { hosts: [], assignAll: true, roundRobinWindowDays: 30 });
    const { url } = await link("bob", { maxUses: 1 });
    expect(url).toMatch(/\/join\/[\w-]+$/);
    await person(db, "fay", "Fay");
    const out = await joinByLink(db, await joiner("eve"), tokenOf(url), NOW + 1000);
    expect(out.teamId).toBe(teamId);
    const [m] = await db.select().from(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, "eve")));
    expect(m.isManager).toBe(false);
    expect((await db.select().from(eventTypeHost).where(eq(eventTypeHost.eventTypeId, et))).map((h) => h.userId)).toContain("eve");
    expect(await code(joinByLink(db, await joiner("fay"), tokenOf(url), NOW + 2000))).toBe("INVITATION_NOT_FOUND");
  });

  it("refuses expired, revoked and unknown links", async () => {
    const { url, id } = await link("bob", { expiresInDays: 1 });
    expect(await code(joinByLink(db, await joiner("eve"), tokenOf(url), NOW + 2 * DAY))).toBe("INVITATION_NOT_FOUND");
    await revokeInviteLink(db, who("bob"), teamId, id);
    expect(await code(joinByLink(db, await joiner("eve"), tokenOf(url), NOW + 1000))).toBe("INVITATION_NOT_FOUND");
    expect(await code(joinByLink(db, await joiner("eve"), "nope", NOW))).toBe("INVITATION_NOT_FOUND");
  });

  it("needs a verified email", async () => {
    const { url } = await link();
    expect(await code(joinByLink(db, { id: "eve", emailVerified: false }, tokenOf(url), NOW))).toBe("EMAIL_NOT_VERIFIED");
    expect(await db.select().from(membership).where(eq(membership.userId, "eve"))).toEqual([]);
  });

  it("answers ALREADY_MEMBER without using up the link", async () => {
    const { url } = await link("bob", { maxUses: 1 });
    expect(await code(joinByLink(db, await joiner("cy"), tokenOf(url), NOW + 1000))).toBe("ALREADY_MEMBER");
    expect((await db.select().from(teamInviteLink))[0].uses).toBe(0);
    expect(await code(joinByLink(db, await joiner("eve"), tokenOf(url), NOW + 2000))).toBe("OK");
    expect((await db.select().from(teamInviteLink))[0].uses).toBe(1);
  });

  it("limits join attempts to 10 an hour per user", async () => {
    for (let i = 0; i < 10; i++) await code(joinByLink(db, await joiner("eve"), "nope", NOW + i));
    expect(await code(joinByLink(db, await joiner("eve"), "nope", NOW + 100))).toBe("RATE_LIMITED");
  });

  it("is for admins with a verified email; admins can list and revoke, others cannot", async () => {
    expect(await code(link("cy"))).toBe("FORBIDDEN");
    expect(await code(link("dee"))).toBe("FORBIDDEN");
    expect(await code(link("eve"))).toBe("NOT_FOUND");
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, "bob"));
    expect(await code(link("bob"))).toBe("EMAIL_NOT_VERIFIED");
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, "bob"));
    const { id, url } = await link("bob");
    expect(await listInviteLinks(db, cipher, who("bob"), teamId, APP)).toEqual([
      expect.objectContaining({ id, url, uses: 0, maxUses: null }),
    ]);
    expect(await code(listInviteLinks(db, cipher, who("cy"), teamId))).toBe("FORBIDDEN");
    expect(await code(listInviteLinks(db, cipher, who("dee"), teamId))).toBe("FORBIDDEN");
    expect(await code(revokeInviteLink(db, who("cy"), teamId, id))).toBe("FORBIDDEN");
    expect(await code(revokeInviteLink(db, who("dee"), teamId, id))).toBe("FORBIDDEN");
    expect(await code(revokeInviteLink(db, who("eve"), teamId, id))).toBe("NOT_FOUND");
    expect(await db.$count(teamInviteLink)).toBe(1);
    expect(await code(revokeInviteLink(db, who("bob"), teamId, "missing"))).toBe("INVITATION_NOT_FOUND");
  });

  it("does not revoke another team's link through this team", async () => {
    const { id } = await link("bob");
    const other = await createTeam(db, "ada", { name: "Other", slug: "other", logoUrl: null, brandColor: null });
    expect(await code(revokeInviteLink(db, who("bob"), other, id))).toBe("INVITATION_NOT_FOUND");
  });
});
