import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auditEvent, membership, user } from "@/db/schema";
import type { AuditSource } from "@/features/audit/server/source";
import type { TeamActor } from "@/features/teams/server/access";
import { createInviteLink, importInvitesCsv, joinByLink, revokeInviteLink } from "@/features/teams/server/invites";
import { removeMember } from "@/features/teams/server/removal";
import {
  acceptInvitation,
  addMember,
  cancelInvitation,
  createTeam,
  deleteTeam,
  inviteMember,
  setManager,
  updateTeam,
  updateTeamLimits,
} from "@/features/teams/server/service";
import { clearAuditLog, testDatabase } from "./helpers";
import { adminActor, code, NOW, world } from "./team-fixtures";

/** ADM-010: who changed a team, its people and its invitations is in the audit log. */

const { db, close } = testDatabase();
afterAll(close);

// The admin action reads the session, the request headers and the shared database handle.
const signedIn = vi.hoisted(() => ({ id: "ada" }));
vi.mock("@/lib/auth/session", async () => {
  const { user: users } = await import("@/db/schema");
  const { eq: same } = await import("drizzle-orm");
  const current = async () => (await db.select().from(users).where(same(users.id, signedIn.id)))[0];
  return { requireUser: current, requireAdminAction: async () => ((await current())?.role === "admin" ? current() : null), getSession: async () => null };
});
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9, 10.0.0.2", "user-agent": "Audit test browser" }),
}));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {}, notFound: () => {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", TRUSTED_PROXIES: ["10.0.0.0/8"] }) }));
vi.mock("@/lib/crypto/encryption", async (orig) => ({
  ...(await orig<typeof import("@/lib/crypto/encryption")>()),
  cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }),
}));

const adminTeams = await import("@/features/admin-teams/server/actions");
const teamActions = await import("@/features/teams/server/actions");
const inviteActions = await import("@/features/teams/server/invite-actions");

const identity = { encrypt: (s: string) => s, decrypt: (s: string) => s } as unknown as import("@/lib/crypto/encryption").Cipher;
const source: AuditSource = { actor: { id: "ada", label: "Ada <ada@example.com>" }, ip: "203.0.113.9", userAgent: "UA" };
const noHooks = { onCancelled: async () => {}, onReassigned: async () => {} };
const events = (action?: string) => db.select().from(auditEvent).where(action ? eq(auditEvent.action, action) : undefined);
const payload = (value: unknown) => {
  const data = new FormData();
  data.set("payload", JSON.stringify(value));
  return data;
};

let teamId = "";
let ada: TeamActor;

beforeEach(async () => {
  teamId = await world(db);
  ada = { ...(await adminActor(db, "ada")), source };
  signedIn.id = "ada";
  await clearAuditLog(db);
});

describe("teams (ADM-010)", () => {
  it("records a new team with its creator, address and user agent from the admin action", async () => {
    const form = new FormData();
    form.set("payload", JSON.stringify({ name: "Beta", slug: "beta", isPrivate: false }));
    await adminTeams.createTeamAction({ status: "idle" }, form);
    const [event] = await events("team.created");
    expect(event).toMatchObject({
      actorId: "ada",
      actorLabel: "Ada <ada@example.com>",
      targetType: "team",
      targetLabel: "Beta",
      ip: "203.0.113.9",
      userAgent: "Audit test browser",
      data: { slug: "beta" },
    });
  });

  it("records nothing when a non-admin's action is refused", async () => {
    signedIn.id = "cy";
    await adminTeams.createTeamAction({ status: "idle" }, payload({ name: "Gamma", slug: "gamma", isPrivate: false }));
    expect(await events()).toEqual([]);
  });

  it("records nothing when the team can't be made (slug taken)", async () => {
    expect(await code(createTeam(db, "ada", { name: "Again", slug: "acme", logoUrl: null, brandColor: null }, source))).toBe("SLUG_TAKEN");
    expect(await events()).toEqual([]);
  });

  it("records which fields of the team changed, by name only", async () => {
    await updateTeam(db, ada, teamId, { name: "Acme Inc", slug: "acme", logoUrl: null, brandColor: null });
    await updateTeamLimits(db, ada, teamId, { bookingLimits: { day: 3 }, durationLimits: {} });
    const updates = await events("team.updated");
    expect(updates.map((e) => e.data)).toEqual(expect.arrayContaining([{ keys: ["name"] }, { keys: ["bookingLimits"] }]));
    expect(updates[0]).toMatchObject({ actorId: "ada", targetType: "team", targetId: teamId, ip: "203.0.113.9" });
  });

  it("records a deleted team, and nothing for a member who may not delete it", async () => {
    expect(await code(deleteTeam(db, { id: "cy", role: "user" }, teamId, NOW))).toBe("FORBIDDEN");
    expect(await events()).toEqual([]);
    await deleteTeam(db, ada, teamId, NOW);
    expect(await events("team.deleted")).toMatchObject([{ actorId: "ada", targetType: "team", targetId: teamId, targetLabel: "Acme" }]);
  });

  it("records a team created through the API with the bare actor", async () => {
    const id = await createTeam(db, "ada", { name: "Api", slug: "api", logoUrl: null, brandColor: null });
    expect(await events("team.created")).toMatchObject([{ actorId: "ada", actorLabel: null, targetId: id, ip: null }]);
  });
});

describe("team members (ADM-010)", () => {
  it("records an added member and a changed manager mark", async () => {
    await addMember(db, ada, teamId, "eve", { isManager: true });
    await setManager(db, ada, teamId, "cy", true);
    expect(await events("team.member_added")).toMatchObject([
      { actorId: "ada", targetType: "team", targetId: teamId, data: { userId: "eve", label: "Eve <eve@example.com>", isManager: true } },
    ]);
    expect(await events("team.manager_changed")).toMatchObject([{ actorId: "ada", data: { userId: "cy", isManager: true } }]);
  });

  it("records nothing for a member who may not change the team", async () => {
    const cy: TeamActor = { id: "cy", role: "user" };
    expect(await code(addMember(db, cy, teamId, "eve"))).toBe("FORBIDDEN");
    expect(await code(setManager(db, cy, teamId, "dee", true))).toBe("FORBIDDEN");
    expect(await code(removeMember(db, { actorId: cy, teamId, userId: "dee", futureBookings: "cancel", now: NOW }, noHooks))).toBe("FORBIDDEN");
    expect(await events()).toEqual([]);
  });

  it("records a removed member with what happened to their bookings", async () => {
    await removeMember(db, { actorId: ada, teamId, userId: "dee", futureBookings: "cancel", now: NOW }, noHooks);
    expect(await events("team.member_removed")).toMatchObject([
      { actorId: "ada", targetId: teamId, data: { userId: "dee", label: "Dee <dee@example.com>", futureBookings: "cancel", cancelled: 0, reassigned: 0 } },
    ]);
  });

  it("records the manager change from the team action with the request's address", async () => {
    await teamActions.setManagerAction(teamId, { status: "idle" }, payload({ userId: "dee", isManager: true }));
    expect(await events("team.manager_changed")).toMatchObject([{ actorId: "ada", actorLabel: "Ada <ada@example.com>", ip: "203.0.113.9", userAgent: "Audit test browser" }]);
  });
});

describe("invitations (ADM-010)", () => {
  it("records an invitation and its acceptance by the invitee", async () => {
    await db.insert(user).values({ id: "new", name: "New", email: "new@example.com", emailVerified: true });
    const invite = await inviteMember(db, ada, teamId, { email: "New@Example.com" }, NOW);
    expect(await events("user.invited")).toMatchObject([{ actorId: "ada", targetType: "team", targetId: teamId, targetLabel: "Acme", data: { email: "new@example.com" } }]);
    await acceptInvitation(db, { id: "new", email: "new@example.com", emailVerified: true }, invite.invitationId, NOW);
    expect(await events("team.member_added")).toMatchObject([{ actorId: "new", targetId: teamId, data: { userId: "new", via: "invitation", isManager: false } }]);
  });

  it("records each invitation of a CSV import, and nothing for a member who may not invite", async () => {
    expect(await code(importInvitesCsv(db, { id: "cy", role: "user" }, teamId, "email\nx@example.com\n", NOW))).toBe("FORBIDDEN");
    expect(await events()).toEqual([]);
    await importInvitesCsv(db, ada, teamId, "email\nx@example.com\ny@example.com\n", NOW);
    expect((await events("user.invited")).map((e) => e.data.email).sort()).toEqual(["x@example.com", "y@example.com"]);
  });

  it("records a cancelled invitation with the address, and nothing for a member who may not cancel", async () => {
    const invite = await inviteMember(db, ada, teamId, { email: "new@example.com" }, NOW);
    await clearAuditLog(db);
    expect(await code(cancelInvitation(db, { id: "cy", role: "user" }, teamId, invite.invitationId))).toBe("FORBIDDEN");
    expect(await events()).toEqual([]);
    await cancelInvitation(db, ada, teamId, invite.invitationId);
    expect(await events()).toMatchObject([
      { action: "user.invitation_revoked", actorId: "ada", targetType: "team", targetId: teamId, targetLabel: "Acme", data: { email: "new@example.com", invitationId: invite.invitationId } },
    ]);
  });

  it("records the cancel from the team action with the request's address", async () => {
    const invite = await inviteMember(db, ada, teamId, { email: "new@example.com" }, NOW);
    await clearAuditLog(db);
    await teamActions.cancelInvitationAction(teamId, invite.invitationId);
    expect(await events("user.invitation_revoked")).toMatchObject([{ actorId: "ada", ip: "203.0.113.9", userAgent: "Audit test browser" }]);
  });

  it("records an invite link made and revoked, never its token", async () => {
    const link = await createInviteLink(db, identity, ada, teamId, { expiresInDays: 7, maxUses: 5 }, NOW, "https://cal.test");
    const token = link.url.split("/").at(-1)!;
    expect(await events("team.invite_link_created")).toMatchObject([
      { actorId: "ada", targetType: "team", targetId: teamId, targetLabel: "Acme", data: { linkId: link.id, expiresAt: new Date(NOW + 7 * 86_400_000).toISOString(), maxUses: 5 } },
    ]);
    await revokeInviteLink(db, ada, teamId, link.id);
    expect(await events("team.invite_link_revoked")).toMatchObject([{ actorId: "ada", targetId: teamId, data: { linkId: link.id, uses: 0 } }]);
    expect(JSON.stringify(await events())).not.toContain(token);
  });

  it("records nothing for a link a member may not make or revoke", async () => {
    expect(await code(createInviteLink(db, identity, { id: "cy", role: "user" }, teamId, { expiresInDays: 7, maxUses: null }, NOW, "https://cal.test"))).toBe("FORBIDDEN");
    const link = await createInviteLink(db, identity, ada, teamId, { expiresInDays: 7, maxUses: null }, NOW, "https://cal.test");
    await clearAuditLog(db);
    expect(await code(revokeInviteLink(db, { id: "cy", role: "user" }, teamId, link.id))).toBe("FORBIDDEN");
    expect(await code(revokeInviteLink(db, ada, teamId, "missing"))).toBe("INVITATION_NOT_FOUND");
    expect(await events()).toEqual([]);
  });

  it("records invite links from the team actions with the request's address", async () => {
    expect((await inviteActions.createInviteLinkAction(teamId, { status: "idle" }, payload({ expiresInDays: 3, maxUses: null }))).status).toBe("success");
    const [made] = await events("team.invite_link_created");
    expect(made).toMatchObject({ actorId: "ada", actorLabel: "Ada <ada@example.com>", ip: "203.0.113.9", userAgent: "Audit test browser", data: { maxUses: null } });
    await inviteActions.revokeInviteLinkAction(teamId, made.data.linkId as string);
    expect(await events("team.invite_link_revoked")).toMatchObject([{ actorId: "ada", ip: "203.0.113.9", data: { linkId: made.data.linkId } }]);
  });

  it("records a join through an invite link as the joiner", async () => {
    const link = await createInviteLink(db, identity, ada, teamId, { expiresInDays: 7, maxUses: null }, NOW, "https://cal.test");
    await joinByLink(db, { id: "eve", emailVerified: true }, link.url.split("/").at(-1)!, NOW);
    const rows = await db.select().from(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, "eve")));
    expect(rows).toHaveLength(1);
    expect(await events("team.member_added")).toMatchObject([{ actorId: "eve", targetId: teamId, data: { userId: "eve", via: "invite_link" } }]);
  });
});
