import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { membership, teamInvitation, teamInviteLink, user } from "@/db/schema";
import { saveAttribute, setMemberAttributes } from "@/features/attributes/server/service";
import { invitationEmail } from "@/features/teams/server/invitation-email";
import { createInviteLink, inviteLinkForJoin, joinByLink } from "@/features/teams/server/invites";
import { listMyInvitations } from "@/features/teams/server/service";
import { idle } from "@/lib/actions";
import type { Env } from "@/lib/env";
import { testDatabase } from "./helpers";
import { adminActor, manager, NOW, person, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

const { db, close } = testDatabase();
afterAll(close);

// The actions read the session, the shared database handle, the environment and the job queue.
const session = vi.hoisted(() => ({ userId: "bob" }));
const sent = vi.hoisted(() => [] as { to: string; sealed: string }[]);
// These suites are not about the audit log (see audit-*.int.test.ts): the actions' audit source is the bare actor.
vi.mock("@/features/audit/server/request", () => ({ requestAuditSource: async (u: { id: string }) => ({ actor: { id: u.id } }) }));
vi.mock("@/lib/auth/session", async () => {
  const { user: users } = await import("@/db/schema");
  const { eq: same } = await import("drizzle-orm");
  return {
    requireUser: async () => {
      const [row] = await db.select().from(users).where(same(users.id, session.userId));
      return row;
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {}, notFound: () => {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", OIDC_ONLY: false, oidc: null, meetingServer: null }) }));
vi.mock("@/lib/crypto/encryption", async (orig) => ({
  ...(await orig<typeof import("@/lib/crypto/encryption")>()),
  cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }),
}));
vi.mock("@/lib/jobs/enqueue", () => ({
  enqueue: async (_queue: string, payload: { to: string; sealed: string }) => {
    sent.push(payload);
    return "job";
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key, getLocale: async () => "en" }));

const { linkState, loadMembers, MAX_CANDIDATES } = await import("@/features/teams/components/members-tab");
const { addMemberAction, respondToInvitationAction, setManagerAction, inviteMemberAction } = await import("@/features/teams/server/actions");
const { createInviteLinkAction, importInvitesCsvAction: importCsvInvitesAction } = await import("@/features/teams/server/invite-actions");

const identity = { encrypt: (s: string) => s, decrypt: (s: string) => s } as unknown as import("@/lib/crypto/encryption").Cipher;
const DAY = 86_400_000;
const as = (id: string) => {
  session.userId = id;
};
const payload = (value: unknown) => {
  const data = new FormData();
  data.set("payload", JSON.stringify(value));
  return data;
};
const csv = (text: string) => {
  const data = new FormData();
  data.set("file", new File([text], "people.csv", { type: "text/csv" }));
  return data;
};
const IDLE_CSV = { status: "idle" as const, invited: [], skipped: [], errors: [] };
const isManager = async (teamId: string, userId: string) =>
  (await db.select({ m: membership.isManager }).from(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, userId))))[0]?.m;

let teamId: string;
let bob: TeamActor;
const dee: TeamActor = { id: "dee", role: "user" };
const viewer = { admin: { admin: true, manager: false, inTeam: true }, manager: { admin: false, manager: true, inTeam: true } };

/** "bob" is a server admin in "acme", "dee" its manager, "cy" a member; "eve" and "fay" have accounts outside it. */
beforeEach(async () => {
  teamId = await world(db);
  bob = await adminActor(db, "bob");
  await manager(db, teamId, "dee");
  await person(db, "fay", "Fay");
  sent.length = 0;
  as("bob");
});

describe("the Members tab's data", () => {
  it("gives an admin the members, pending invitations, links and, while Add member is open, who can be added", async () => {
    await db.insert(teamInvitation).values({ id: "inv1", teamId, email: "new@example.com", invitedBy: "bob", expiresAt: new Date(NOW + DAY) });
    await db.update(user).set({ disabledAt: new Date(NOW) }).where(eq(user.id, "fay"));
    const data = await loadMembers(db, bob, viewer.admin, teamId, { cipher: identity, appUrl: "https://cal.test", candidates: true });
    expect(data.members.map((m) => [m.userId, m.isManager])).toEqual([
      ["bob", false],
      ["cy", false],
      ["dee", true],
    ]);
    expect(data.invitations.map((i) => i.email)).toEqual(["new@example.com"]);
    // A disabled account and the team's own people are not offered.
    expect(data.candidates.map((c) => c.id)).toEqual(["ada", "eve"]);
    expect(data.capped).toBe(false);
  });

  it("searches who can be added on the server, and says when the list is cut short", async () => {
    const found = await loadMembers(db, bob, viewer.admin, teamId, { cipher: identity, appUrl: "", candidates: true, find: "EVE@" });
    expect(found.candidates.map((c) => c.id)).toEqual(["eve"]);
    // "%" and "_" are matched as themselves, not as wildcards.
    const literal = await loadMembers(db, bob, viewer.admin, teamId, { cipher: identity, appUrl: "", candidates: true, find: "%" });
    expect(literal.candidates).toEqual([]);
    await db.insert(user).values(
      Array.from({ length: MAX_CANDIDATES }, (_, i) => ({ id: `p${i}`, name: `Person ${i}`, email: `p${i}@example.com`, username: `p${i}`, timeZone: "UTC" })),
    );
    const many = await loadMembers(db, bob, viewer.admin, teamId, { cipher: identity, appUrl: "", candidates: true });
    expect(many.candidates).toHaveLength(MAX_CANDIDATES);
    expect(many.capped).toBe(true);
  });

  it("gives a manager the table and the attribute values, and never loads the admin's parts", async () => {
    const attributeId = await saveAttribute(db, dee, teamId, null, { name: "Region", slug: "region", type: "single_select", options: [{ value: "EU" }, { value: "US" }] });
    const data0 = await loadMembers(db, dee, viewer.manager, teamId, { cipher: identity, appUrl: "https://cal.test" });
    const eu = data0.attributes[0].options.find((o) => o.value === "EU")!;
    await setMemberAttributes(db, dee, teamId, "cy", [{ attributeId, optionId: eu.id, value: null, weight: null }]);
    const data = await loadMembers(db, dee, viewer.manager, teamId, { cipher: identity, appUrl: "https://cal.test", candidates: true });
    expect(data.invitations).toEqual([]);
    expect(data.links).toEqual([]);
    expect(data.candidates).toEqual([]);
    expect(data.attributes.map((a) => [a.slug, a.options.map((o) => o.value)])).toEqual([["region", ["EU", "US"]]]);
    expect(data.valuesByMember).toEqual({ cy: [expect.objectContaining({ attributeId, optionId: eu.id })] });
  });

  it("is refused to a plain team member and to an outsider", async () => {
    await expect(loadMembers(db, { id: "cy", role: "user" }, viewer.manager, teamId, { cipher: identity, appUrl: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(loadMembers(db, { id: "eve", role: "user" }, viewer.manager, teamId, { cipher: identity, appUrl: "" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("Add member and the manager flag", () => {
  it("adds an existing account at once, not a manager unless asked", async () => {
    expect((await addMemberAction(teamId, idle, payload({ userId: "eve" }))).status).toBe("success");
    expect(await isManager(teamId, "eve")).toBe(false);
    expect((await addMemberAction(teamId, idle, payload({ userId: "fay", isManager: true }))).status).toBe("success");
    expect(await isManager(teamId, "fay")).toBe(true);
  });

  it("makes a member a manager and back, for admins only", async () => {
    await setManagerAction(teamId, idle, payload({ userId: "cy", isManager: true }));
    expect(await isManager(teamId, "cy")).toBe(true);
    await setManagerAction(teamId, idle, payload({ userId: "cy", isManager: false }));
    expect(await isManager(teamId, "cy")).toBe(false);
    as("dee");
    expect((await setManagerAction(teamId, idle, payload({ userId: "cy", isManager: true }))).status).toBe("error");
    expect((await addMemberAction(teamId, idle, payload({ userId: "eve" }))).status).toBe("error");
    expect(await isManager(teamId, "cy")).toBe(false);
  });
});

describe("email invitations and the Home card", () => {
  it("links the email to Home, where the invitee accepts and joins as a team member", async () => {
    expect((await inviteMemberAction(teamId, idle, payload({ email: "eve@example.com" }))).status).toBe("success");
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].sealed).url).toBe("https://cal.test/home");
    const [invitation] = await listMyInvitations(db, { id: "eve", email: "eve@example.com", emailVerified: true }, Date.now());
    expect(invitation).toMatchObject({ teamName: "Acme", inviterName: "Bob" });
    as("eve");
    expect((await respondToInvitationAction(invitation.id, true, idle)).status).toBe("success");
    expect(await isManager(teamId, "eve")).toBe(false);
    expect(await listMyInvitations(db, { id: "eve", email: "eve@example.com", emailVerified: true }, Date.now())).toEqual([]);
  });

  it("declines without joining", async () => {
    await inviteMemberAction(teamId, idle, payload({ email: "fay@example.com" }));
    const [invitation] = await listMyInvitations(db, { id: "fay", email: "fay@example.com", emailVerified: true }, Date.now());
    as("fay");
    expect((await respondToInvitationAction(invitation.id, false, idle)).status).toBe("success");
    expect(await isManager(teamId, "fay")).toBeUndefined();
    expect(await db.$count(teamInvitation, eq(teamInvitation.teamId, teamId))).toBe(0);
  });

  it("builds the same Home link for the API's invitations", () => {
    const email = invitationEmail({ APP_URL: "https://cal.test", OIDC_ONLY: false } as Env, { teamName: "Acme", inviterName: "Bob" }, "x@example.com");
    expect(email.props).toMatchObject({ url: "https://cal.test/home" });
  });
});

describe("invite links", () => {
  it("takes the sheet's defaults: 7 days, no limit", async () => {
    const before = Date.now();
    expect((await createInviteLinkAction(teamId, idle, payload({ expiresInDays: 7, maxUses: null }))).status).toBe("success");
    const [link] = await db.select().from(teamInviteLink).where(eq(teamInviteLink.teamId, teamId));
    expect(link.maxUses).toBeNull();
    expect(link.expiresAt.getTime() - before).toBeGreaterThanOrEqual(7 * DAY - 1000);
    expect(link.expiresAt.getTime() - before).toBeLessThanOrEqual(7 * DAY + 5000);
    const data = await loadMembers(db, bob, viewer.admin, teamId, { cipher: identity, appUrl: "https://cal.test" });
    expect(data.links).toHaveLength(1);
    expect(data.links[0].url).toMatch(/^https:\/\/cal\.test\/join\/[A-Za-z0-9_-]{43}$/);
  });

  it("keeps expiry within 1 to 30 days and max uses within 1 to 1000", async () => {
    for (const bad of [
      { expiresInDays: 0, maxUses: null },
      { expiresInDays: 31, maxUses: null },
      { expiresInDays: 7, maxUses: 0 },
      { expiresInDays: 7, maxUses: 1001 },
    ]) {
      expect((await createInviteLinkAction(teamId, idle, payload(bad))).status).toBe("error");
    }
    expect((await createInviteLinkAction(teamId, idle, payload({ expiresInDays: 30, maxUses: 1000 }))).status).toBe("success");
    expect((await createInviteLinkAction(teamId, idle, payload({ expiresInDays: 1, maxUses: 1 }))).status).toBe("success");
  });

  it("tells the person whose join took a link's last use that they joined, and anyone after that that it is used up", async () => {
    const { url } = await createInviteLink(db, identity, bob, teamId, { expiresInDays: 7, maxUses: 1 }, Date.now(), "https://cal.test");
    const token = url.split("/join/")[1];
    expect(await inviteLinkForJoin(db, "eve", token, Date.now())).toEqual({ teamId, teamName: "Acme", open: true, member: false });
    await joinByLink(db, { id: "eve", emailVerified: true }, token, Date.now());
    expect(await inviteLinkForJoin(db, "eve", token, Date.now())).toEqual({ teamId, teamName: "Acme", open: false, member: true });
    expect(await inviteLinkForJoin(db, "fay", token, Date.now())).toMatchObject({ open: false, member: false });
    expect(await inviteLinkForJoin(db, "eve", "not-a-link-token-at-all", Date.now())).toBeNull();
    expect(await inviteLinkForJoin(db, "eve", "../../etc", Date.now())).toBeNull();
  });

  it("shows a link as open, expired or used up", () => {
    const now = NOW;
    expect(linkState({ expiresAt: new Date(now + DAY), uses: 3, maxUses: null }, now)).toBe("open");
    expect(linkState({ expiresAt: new Date(now), uses: 0, maxUses: null }, now)).toBe("expired");
    expect(linkState({ expiresAt: new Date(now + DAY), uses: 5, maxUses: 5 }, now)).toBe("used-up");
  });
});

describe("CSV invitations", () => {
  it("says who was invited, who was skipped and which lines failed, and emails each invitation", async () => {
    const outcome = await importCsvInvitesAction(teamId, IDLE_CSV, csv("name,email\nNew One,n1@example.com\nCy,cy@example.com\nBad,not-an-email\nNew Two,n2@example.com\n"));
    expect(outcome.status).toBe("done");
    expect(outcome.invited).toEqual(["n1@example.com", "n2@example.com"]);
    expect(outcome.skipped).toEqual([{ line: 3, email: "cy@example.com", reason: "Already a member" }]);
    expect(outcome.errors).toEqual([{ line: 4, email: undefined, message: "Not a valid email address." }]);
    expect(sent.map((s) => s.to)).toEqual(["n1@example.com", "n2@example.com"]);
  });

  it("reports a file without an email column against its header line", async () => {
    const outcome = await importCsvInvitesAction(teamId, IDLE_CSV, csv("name\nNew One\n"));
    expect(outcome).toMatchObject({ status: "done", invited: [], skipped: [], errors: [{ line: 1, message: "The header needs an email column." }] });
  });

  it("refuses a missing file and a manager", async () => {
    expect(await importCsvInvitesAction(teamId, IDLE_CSV, new FormData())).toMatchObject({ status: "error", error: "noFile" });
    as("dee");
    expect(await importCsvInvitesAction(teamId, IDLE_CSV, csv("email\nn1@example.com\n"))).toMatchObject({ status: "error", error: "forbidden" });
    expect(sent).toEqual([]);
  });
});
