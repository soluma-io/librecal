import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditEvent, instanceInvitation, user } from "@/db/schema";
import type { AuditSource } from "@/features/audit/server/source";
import {
  acceptInstanceInvitation,
  hasOpenInstanceInvitation,
  INSTANCE_INVITATION_TTL_MS,
  inviteToInstance,
  listInstanceInvitations,
  renewInstanceInvitation,
  revokeInstanceInvitation,
} from "@/features/admin-users/server/invitations";
import { authRequest, clearAuditLog, resetDatabase, testAuth, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const NOW = Date.UTC(2030, 0, 10);
const DAY = 86_400_000;

const invitationOf = async (email: string) => (await db.select().from(instanceInvitation).where(eq(instanceInvitation.email, email)))[0];
const accountOf = async (email: string) => (await db.select().from(user).where(eq(user.email, email)))[0];
const events = (action: string) => db.select().from(auditEvent).where(eq(auditEvent.action, action));

describe("instance invitations (Settings > Users)", () => {
  beforeEach(async () => {
    await resetDatabase(db);
    await db.insert(user).values([
      { id: "a1", name: "Ada Admin", email: "ada@example.com", role: "admin", emailVerified: true },
      { id: "u1", name: "Grace", email: "grace@example.com", emailVerified: true },
    ]);
  });

  it("invites each address lower-cased with one role and 14 days, in the inviter's name", async () => {
    const result = await inviteToInstance(db, "a1", { emails: ["New@Example.com", "two@example.com"], role: "admin" }, NOW);
    expect(result).toMatchObject({ ok: true, inviterName: "Ada Admin" });
    if (!result.ok) throw new Error("expected invitations");
    expect(result.invitations.map((i) => i.email).toSorted()).toEqual(["new@example.com", "two@example.com"]);
    expect(await invitationOf("new@example.com")).toMatchObject({
      role: "admin",
      invitedBy: "a1",
      createdAt: new Date(NOW),
      expiresAt: new Date(NOW + INSTANCE_INVITATION_TTL_MS),
      acceptedAt: null,
    });
  });

  it("refuses all, inviting nobody, when an address already has an account (any case)", async () => {
    const result = await inviteToInstance(db, "a1", { emails: ["fresh@example.com", "GRACE@example.com"], role: "user" }, NOW);
    expect(result).toEqual({ ok: false, registered: ["grace@example.com"] });
    expect(await db.select().from(instanceInvitation)).toHaveLength(0);
  });

  it("renews an address invited again: the new role and a new 14 days, one row", async () => {
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "user" }, NOW);
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "admin" }, NOW + DAY);
    const rows = await db.select().from(instanceInvitation);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: "admin", expiresAt: new Date(NOW + DAY + INSTANCE_INVITATION_TTL_MS) });
  });

  it("lists unused invitations newest first, expired ones included, used ones and registered addresses left out", async () => {
    await inviteToInstance(db, "a1", { emails: ["old@example.com"], role: "user" }, NOW - 20 * DAY);
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "admin" }, NOW);
    await inviteToInstance(db, "a1", { emails: ["used@example.com", "joined@example.com"], role: "user" }, NOW - DAY);
    await db.update(instanceInvitation).set({ acceptedAt: new Date(NOW) }).where(eq(instanceInvitation.email, "used@example.com"));
    await db.insert(user).values({ id: "u2", name: "Joined", email: "joined@example.com" });
    const rows = await listInstanceInvitations(db);
    expect(rows.map((r) => [r.email, r.role])).toEqual([
      ["new@example.com", "admin"],
      ["old@example.com", "user"],
    ]);
    expect(rows[1].expiresAt.getTime()).toBeLessThan(NOW);
  });

  it("resends (another 14 days) and revokes only unused invitations", async () => {
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "user" }, NOW - 20 * DAY);
    const { id } = await invitationOf("new@example.com");
    expect(await hasOpenInstanceInvitation(db, "new@example.com", new Date(NOW))).toBe(false);
    expect(await renewInstanceInvitation(db, "a1", id, NOW)).toEqual({ email: "new@example.com", role: "user", inviterName: "Ada Admin" });
    expect(await hasOpenInstanceInvitation(db, "NEW@example.com", new Date(NOW))).toBe(true);
    expect(await revokeInstanceInvitation(db, id)).toBe(true);
    expect(await revokeInstanceInvitation(db, id)).toBe(false);
    expect(await renewInstanceInvitation(db, "a1", id, NOW)).toBeNull();
    expect(await hasOpenInstanceInvitation(db, "new@example.com", new Date(NOW))).toBe(false);
  });

  it("does not resend to an address that has an account by now", async () => {
    await inviteToInstance(db, "a1", { emails: ["late@example.com"], role: "user" }, NOW);
    await db.insert(user).values({ id: "u3", name: "Late", email: "late@example.com" });
    expect(await renewInstanceInvitation(db, "a1", (await invitationOf("late@example.com")).id, NOW)).toBeNull();
  });

  it("accepting gives the invitation's role once, and never demotes", async () => {
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "admin" }, NOW);
    await db.insert(user).values({ id: "n1", name: "New", email: "new@example.com", emailVerified: true });
    expect(await acceptInstanceInvitation(db, { id: "n1", email: "New@example.com" }, new Date(NOW + DAY))).toBe("admin");
    expect((await accountOf("new@example.com")).role).toBe("admin");
    expect((await invitationOf("new@example.com")).acceptedAt).toEqual(new Date(NOW + DAY));
    expect(await acceptInstanceInvitation(db, { id: "n1", email: "new@example.com" }, new Date(NOW + DAY))).toBeNull();
    // An expired invitation is not used, and a member invitation leaves an admin an admin.
    await inviteToInstance(db, "a1", { emails: ["exp@example.com"], role: "admin" }, NOW - 20 * DAY);
    expect(await acceptInstanceInvitation(db, { id: "a1", email: "exp@example.com" }, new Date(NOW))).toBeNull();
    await inviteToInstance(db, "a1", { emails: ["member@example.com"], role: "user" }, NOW);
    expect(await acceptInstanceInvitation(db, { id: "a1", email: "member@example.com" }, new Date(NOW))).toBe("user");
    expect((await accountOf("ada@example.com")).role).toBe("admin");
  });
});

describe("instance invitations in the audit log (ADM-010)", () => {
  const source: AuditSource = { actor: { id: "a1", label: "Ada Admin <ada@example.com>" }, ip: "203.0.113.40", userAgent: "UA" };
  beforeEach(async () => {
    await resetDatabase(db);
    await clearAuditLog(db);
    await db.insert(user).values([
      { id: "a1", name: "Ada Admin", email: "ada@example.com", role: "admin", emailVerified: true },
      { id: "u1", name: "Grace", email: "grace@example.com", emailVerified: true },
    ]);
  });

  it("records each invited address with its role, by the admin", async () => {
    await inviteToInstance(db, "a1", { emails: ["New@Example.com", "two@example.com"], role: "admin" }, NOW, source);
    const rows = await events("user.invited");
    expect(rows.map((r) => r.targetId).sort()).toEqual(["new@example.com", "two@example.com"]);
    expect(rows[0]).toMatchObject({ actorId: "a1", actorLabel: "Ada Admin <ada@example.com>", targetType: "email", ip: "203.0.113.40", data: { role: "admin" } });
    expect(rows[0].data).toHaveProperty("invitationId");
  });

  it("records nothing when the invitation is refused (an address has an account)", async () => {
    await inviteToInstance(db, "a1", { emails: ["fresh@example.com", "grace@example.com"], role: "user" }, NOW, source);
    expect(await events("user.invited")).toEqual([]);
  });

  it("records a resend and a revoke, and nothing when there was nothing to do", async () => {
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "user" }, NOW, source);
    const { id } = await invitationOf("new@example.com");
    await renewInstanceInvitation(db, "a1", id, NOW, source);
    expect(await events("user.invitation_renewed")).toMatchObject([
      { actorId: "a1", targetType: "email", targetId: "new@example.com", ip: "203.0.113.40", data: { invitationId: id, role: "user" } },
    ]);
    expect(await revokeInstanceInvitation(db, id, source)).toBe(true);
    expect(await events("user.invitation_revoked")).toMatchObject([
      { actorId: "a1", targetType: "email", targetId: "new@example.com", ip: "203.0.113.40", data: { invitationId: id, role: "user" } },
    ]);
    expect(await revokeInstanceInvitation(db, id, source)).toBe(false);
    expect(await renewInstanceInvitation(db, "a1", id, NOW, source)).toBeNull();
    expect(await events("user.invitation_revoked")).toHaveLength(1);
    expect(await events("user.invitation_renewed")).toHaveLength(1);
  });

  it("records an accepted invitation as the new account, with the role it gave", async () => {
    await inviteToInstance(db, "a1", { emails: ["new@example.com"], role: "admin" }, NOW, source);
    await db.insert(user).values({ id: "n1", name: "New", email: "new@example.com", emailVerified: true });
    await acceptInstanceInvitation(db, { id: "n1", email: "new@example.com" }, new Date(NOW + DAY));
    expect(await events("user.invitation_accepted")).toMatchObject([
      { actorId: "n1", targetType: "user", targetId: "n1", targetLabel: "new@example.com", data: { role: "admin" } },
    ]);
    await acceptInstanceInvitation(db, { id: "n1", email: "new@example.com" }, new Date(NOW + DAY));
    expect(await events("user.invitation_accepted")).toHaveLength(1);
  });
});

describe("signing up with an instance invitation (AUTH-005)", () => {
  const PASSWORD = "correct horse battery";
  beforeEach(() => resetDatabase(db));

  const setUp = async (signupMode: "invite_only" | "open") => {
    const harness = testAuth(db, { signupMode });
    // The first account is the bootstrap admin, whatever the mode.
    await harness.auth.handler(authRequest("/sign-up/email", { email: "admin@example.com", password: PASSWORD, name: "Admin" }));
    const [admin] = await db.select().from(user);
    return { ...harness, adminId: admin.id };
  };

  it("lets an invited address in through an email link while invite-only, with the invitation's role", async () => {
    const { auth, sent, adminId } = await setUp("invite_only");
    await inviteToInstance(db, adminId, { emails: ["boss@example.com"], role: "admin" }, Date.now());
    await inviteToInstance(db, adminId, { emails: ["old@example.com"], role: "user" }, Date.now() - 20 * DAY);
    // A password sign-up answers the same as for an uninvited address (no probe, no pre-made account).
    const password = await auth.handler(authRequest("/sign-up/email", { email: "boss@example.com", password: PASSWORD, name: "Boss" }, "203.0.113.31"));
    expect(password.status).toBe(403);
    expect(await accountOf("boss@example.com")).toBeUndefined();

    const linkFor = async (email: string) => {
      await auth.handler(authRequest("/sign-in/magic-link", { email }, "203.0.113.32"));
      return sent.filter((m) => m.template === "magic-link").at(-1)!.props.url;
    };
    await auth.handler(new Request(await linkFor("boss@example.com")));
    expect(await accountOf("boss@example.com")).toMatchObject({ emailVerified: true, role: "admin" });
    expect((await invitationOf("boss@example.com")).acceptedAt).toBeInstanceOf(Date);
    expect(await listInstanceInvitations(db)).toHaveLength(1); // only the expired one is left

    await auth.handler(new Request(await linkFor("old@example.com")));
    expect(await accountOf("old@example.com")).toBeUndefined();
  });

  it("refuses a revoked invitation", async () => {
    const { auth, sent, adminId } = await setUp("invite_only");
    await inviteToInstance(db, adminId, { emails: ["gone@example.com"], role: "user" }, Date.now());
    await revokeInstanceInvitation(db, (await invitationOf("gone@example.com")).id);
    await auth.handler(authRequest("/sign-in/magic-link", { email: "gone@example.com" }, "203.0.113.33"));
    const url = sent.filter((m) => m.template === "magic-link").at(-1)?.props.url;
    if (url) await auth.handler(new Request(url));
    expect(await accountOf("gone@example.com")).toBeUndefined();
  });

  it("never gives an invited role to a password account, even once its address is verified", async () => {
    // Anyone can sign up with a password for an invited address before its owner does; the
    // owner's later link proves the address, not who holds the password.
    const { auth, sent, adminId } = await setUp("open");
    await inviteToInstance(db, adminId, { emails: ["boss@example.com"], role: "admin" }, Date.now());
    const res = await auth.handler(authRequest("/sign-up/email", { email: "boss@example.com", password: PASSWORD, name: "Boss" }, "203.0.113.34"));
    expect(res.status).toBe(200);
    expect(await accountOf("boss@example.com")).toMatchObject({ emailVerified: false, role: "user" });

    const verify = sent.filter((m) => m.to === "boss@example.com").find((m) => m.template === "verify-email");
    if (verify?.template !== "verify-email") throw new Error("no verification email");
    await auth.handler(new Request(verify.props.url));
    expect(await accountOf("boss@example.com")).toMatchObject({ emailVerified: true, role: "user" });
    expect((await invitationOf("boss@example.com")).acceptedAt).toBeNull();
  });
});
