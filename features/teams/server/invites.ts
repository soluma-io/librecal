import { and, asc, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { membership, teamInviteLink, user } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { hashToken, newId, randomToken } from "@/lib/ids";
import { hitAccountLimit } from "@/lib/auth/lockout";
import { parseInviteCsv } from "../invites";
import { atLeast, requireTeamRole, roleIn, TeamError, type TeamRole } from "./access";
import { createInvitation, ensureScheduleFor, joinTeam } from "./service";

/** TEAM-019: invitations from a CSV file and team invite links. Roles are checked here. */

/** Rows a single admin can import per hour, across all their teams. */
export const BULK_INVITE_LIMIT = { windowMs: 3_600_000, max: 100 };
export const JOIN_LINK_LIMIT = { windowMs: 3_600_000, max: 10 };

export type ImportedInvite = { email: string; role: TeamRole; invitationId: string; teamName: string; inviterName: string };
export type FailedInvite = { line: number; email?: string; message: string };

export async function importInvitesCsv(
  db: Database,
  actorId: string,
  teamId: string,
  csv: string,
  now: number,
): Promise<{ invited: ImportedInvite[]; failed: FailedInvite[] }> {
  await requireTeamRole(db, actorId, teamId, "admin");
  const parsed = parseInviteCsv(csv);
  const invited: ImportedInvite[] = [];
  const failed: FailedInvite[] = [...parsed.errors];
  for (const row of parsed.rows) {
    try {
      const out = await createInvitation(db, actorId, teamId, row, now, async () => {
        const limited = await hitAccountLimit(db, { key: `team-invite-bulk:${actorId}`, ...BULK_INVITE_LIMIT, now: new Date(now) });
        if (limited) throw new TeamError("RATE_LIMITED", "bulk");
      });
      invited.push({ email: row.email, role: row.role, ...out });
    } catch (error) {
      if (!(error instanceof TeamError)) throw error;
      const message = rowMessage(error);
      if (!message) throw error;
      failed.push({ line: row.line, email: row.email, message });
    }
  }
  failed.sort((a, b) => a.line - b.line);
  return { invited, failed };
}

function rowMessage(error: TeamError): string | null {
  if (error.code === "ALREADY_MEMBER") return "Already a member";
  if (error.code === "FORBIDDEN") return "Only owners can invite owners";
  if (error.code === "RATE_LIMITED") return error.detail === "bulk" ? "Too many invitations, try again later" : "Too many pending invitations";
  return null;
}

// ---------------------------------------------------------------------------- invite links

export type InviteLinkInput = { role: "member" | "admin"; expiresInDays: number; maxUses: number | null };
export type InviteLinkRow = { id: string; url: string; role: TeamRole; expiresAt: Date; maxUses: number | null; uses: number; createdAt: Date };

/** `appUrl` defaults to APP_URL; callers without a configured environment (tests) pass it. */
const linkUrl = (token: string, appUrl?: string) => `${appUrl ?? getEnv().APP_URL}/join/${token}`;
/** The token is bound to its row id, so a ciphertext copied between rows won't decrypt. */
const aad = (id: string) => `team-invite-link:${id}`;

export async function createInviteLink(
  db: Database,
  cipher: Cipher,
  actorId: string,
  teamId: string,
  input: InviteLinkInput,
  now: number,
  appUrl?: string,
): Promise<{ id: string; url: string }> {
  await requireTeamRole(db, actorId, teamId, "admin");
  const [actor] = await db.select({ verified: user.emailVerified }).from(user).where(eq(user.id, actorId));
  if (!actor?.verified) throw new TeamError("EMAIL_NOT_VERIFIED");
  const id = newId();
  const token = randomToken(32);
  await db.insert(teamInviteLink).values({
    id,
    teamId,
    tokenHash: hashToken(token),
    encryptedToken: cipher.encrypt(token, aad(id)),
    role: input.role,
    createdBy: actorId,
    expiresAt: new Date(now + input.expiresInDays * 86_400_000),
    maxUses: input.maxUses,
  });
  return { id, url: linkUrl(token, appUrl) };
}

export async function listInviteLinks(db: Database, cipher: Cipher, actorId: string, teamId: string, appUrl?: string): Promise<InviteLinkRow[]> {
  await requireTeamRole(db, actorId, teamId, "admin");
  const rows = await db.select().from(teamInviteLink).where(eq(teamInviteLink.teamId, teamId)).orderBy(asc(teamInviteLink.createdAt));
  return rows.map((r) => ({
    id: r.id,
    url: linkUrl(cipher.decrypt(r.encryptedToken, aad(r.id)), appUrl),
    role: r.role,
    expiresAt: r.expiresAt,
    maxUses: r.maxUses,
    uses: r.uses,
    createdAt: r.createdAt,
  }));
}

export async function revokeInviteLink(db: Database, actorId: string, teamId: string, id: string): Promise<void> {
  await requireTeamRole(db, actorId, teamId, "admin");
  const deleted = await db
    .delete(teamInviteLink)
    .where(and(eq(teamInviteLink.id, id), eq(teamInviteLink.teamId, teamId)))
    .returning({ id: teamInviteLink.id });
  if (!deleted.length) throw new TeamError("INVITATION_NOT_FOUND");
}

/**
 * A bearer link: whoever holds it and has a verified email joins. Time-limited, optionally capped
 * in uses, and the role never exceeds what the link's creator still holds.
 */
export async function joinByLink(db: Database, joiner: { id: string; emailVerified: boolean }, token: string, now: number): Promise<{ teamId: string }> {
  if (await hitAccountLimit(db, { key: `team-join-link:${joiner.id}`, ...JOIN_LINK_LIMIT, now: new Date(now) })) throw new TeamError("RATE_LIMITED");
  const teamId = await db.transaction(async (tx) => {
    const [link] = await tx.select().from(teamInviteLink).where(eq(teamInviteLink.tokenHash, hashToken(token))).for("update");
    if (!link || link.expiresAt.getTime() <= now || (link.maxUses !== null && link.uses >= link.maxUses)) throw new TeamError("INVITATION_NOT_FOUND");
    if (!joiner.emailVerified) throw new TeamError("EMAIL_NOT_VERIFIED");
    const [existing] = await tx
      .select({ userId: membership.userId })
      .from(membership)
      .where(and(eq(membership.teamId, link.teamId), eq(membership.userId, joiner.id)));
    if (existing) throw new TeamError("ALREADY_MEMBER");
    const creatorRole = link.createdBy ? await roleIn(tx, link.createdBy, link.teamId) : null;
    const role = creatorRole && atLeast(creatorRole, link.role) ? link.role : "member";
    await joinTeam(tx, link.teamId, joiner.id, role);
    await tx.update(teamInviteLink).set({ uses: link.uses + 1 }).where(eq(teamInviteLink.id, link.id));
    return link.teamId;
  });
  await ensureScheduleFor(db, joiner.id);
  return { teamId };
}
