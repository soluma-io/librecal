import { and, asc, eq, sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import { z } from "zod";
import type { Database, Tx } from "@/db/client";
import { membership, team, teamInvitation } from "@/db/schema";
import { type ApiResult, bad, good, invalid } from "@/features/api/server/event-types";
import { teamAuditSource } from "@/features/audit/server/source";
import { inviteSchema, teamFormSchema } from "@/features/teams/schemas";
import { requireTeam, TeamError } from "@/features/teams/server/access";
import { invitationEmail } from "@/features/teams/server/invitation-email";
import { removeMember } from "@/features/teams/server/removal";
import {
  cancelInvitation,
  createTeam,
  deleteTeam,
  getTeam,
  inviteMember,
  listInvitations,
  listMembers,
  membersOf,
  setManager,
  type TeamInvitationRow,
  type TeamMember,
  type TeamRow,
  updateTeam,
  updateTeamLimits,
} from "@/features/teams/server/service";
import type { Cipher } from "@/lib/crypto/encryption";
import { organizationEnv } from "@/features/instance/server/service";
import type { Env } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { isAdmin, type TeamActor } from "@/features/teams/server/actor";
import { organizationAppUrl } from "@/lib/tenant/origin";

/**
 * Teams, memberships and invitations as the REST API shows them (API-009). The services check
 * the caller: admins decide what a team is and who is in it, managers run how it works. A request
 * comes through an app, which never acts with admin rights, so the admin-only routes answer 403
 * (404 for a team the person is not in) and stay for the dashboard's model, not for apps.
 */

const NO_TEAM = "No such team.";
const FORBIDDEN = "Your role in this team doesn't allow that.";
const FORM_KEYS = new Set(["name", "slug", "logoUrl", "brandColor", "bookingLimits", "durationLimits", "isPrivate"]);
/** What a manager may change on the team; any other key is the team's identity, for admins. */
const LIMIT_KEYS = new Set(["bookingLimits", "durationLimits"]);

/** `PATCH /api/v1/teams/{id}/memberships/{userId}`: marks the member a manager of the team, or not. */
export const memberPatchBody = z.object({ isManager: z.boolean() }).strict();
/** `POST /api/v1/teams/{id}/invitations`: an invitation always joins as a team member. */
export const invitationBody = inviteSchema.pick({ email: true }).strict();
/** `DELETE /api/v1/teams/{id}/memberships/{userId}`, read from the query. */
export const removeQuery = z.object({ futureBookings: z.enum(["reassign", "cancel"]).default("reassign") });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const validId = (id: string) => id.length > 0 && id.length <= 64;

/** The team, and whether the person the request acts for manages it. */
export function teamView(row: TeamRow & { isManager: boolean }) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logoUrl,
    brandColor: row.brandColor,
    isPrivate: row.isPrivate,
    bookingLimits: row.bookingLimits,
    durationLimits: row.durationLimits,
    isManager: row.isManager,
  };
}

const memberView = (m: TeamMember) => ({ userId: m.userId, name: m.name, email: m.email, username: m.username, isManager: m.isManager });

const invitationView = (i: TeamInvitationRow) => ({
  id: i.id,
  email: i.email,
  invitedBy: i.invitedBy,
  expiresAt: i.expiresAt.toISOString(),
  createdAt: i.createdAt.toISOString(),
});

/** The service's error as the envelope's code (NOT_FOUND for non-members, so a team's existence stays private). */
function teamFailure(error: unknown): ApiResult<never> {
  if (!(error instanceof TeamError)) throw error;
  switch (error.code) {
    case "NOT_FOUND":
      return bad("not_found", NO_TEAM);
    case "MEMBER_NOT_FOUND":
      return bad("not_found", "No such member of this team.");
    case "INVITATION_NOT_FOUND":
      return bad("not_found", "No such invitation.");
    case "FORBIDDEN":
      if (error.detail === "has_upcoming_bookings") return bad("conflict", "The team has upcoming bookings. Cancel them or turn the event types off first.");
      return bad("forbidden", FORBIDDEN);
    case "SLUG_TAKEN":
      return bad("conflict", "That slug is already taken.", [{ path: "slug", issue: "Already taken" }]);
    case "ALREADY_MEMBER":
      return bad("conflict", "That person is already a member of this team.", [{ path: "email", issue: "Already a member" }]);
    case "RATE_LIMITED":
      return bad("rate_limited", "Too many invitations. Wait a while, or cancel pending ones first.");
    case "EMAIL_NOT_VERIFIED":
      return bad("forbidden", "Verify your email address first.");
    default:
      throw error;
  }
}

async function guarded<T>(run: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  try {
    return await run();
  } catch (error) {
    return teamFailure(error);
  }
}

// ---------------------------------------------------------------------------- teams

/**
 * The teams the caller runs: every team for an admin, the teams they manage for anyone else.
 * A team member who does not manage the team does not see it here. Through an app the person is
 * never an admin, so an app lists the teams they manage.
 */
export async function listApiTeams(db: Database, actor: TeamActor) {
  const mine = and(eq(membership.teamId, team.id), eq(membership.userId, actor.id));
  const rows = isAdmin(actor)
    ? await db.select({ team, isManager: membership.isManager }).from(team).leftJoin(membership, mine).orderBy(asc(team.name))
    : await db.select({ team, isManager: membership.isManager }).from(team).innerJoin(membership, and(mine, eq(membership.isManager, true))).orderBy(asc(team.name));
  return rows.map((r) => teamView({ ...r.team, isManager: r.isManager ?? false }));
}

export function getApiTeam(db: Database, actor: TeamActor, teamId: string) {
  return guarded(async () =>
    validId(teamId) ? good(teamView(await getTeam(db, actor, teamId))) : bad("not_found", NO_TEAM),
  );
}

export async function createApiTeam(
  db: Database,
  actor: TeamActor,
  body: unknown,
): Promise<ApiResult<ReturnType<typeof teamView>>> {
  // Only admins create teams, and an app never acts as an admin.
  if (!isAdmin(actor)) return bad("forbidden", "Only administrators can create teams.");
  const parsed = teamFormSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  return guarded(async () => good(teamView(await getTeam(db, actor, await createTeam(db, actor.id, parsed.data, teamAuditSource(actor))))));
}

/**
 * The stored team merged with the keys sent, then parsed as the dashboard form. Limits alone are
 * for the team's managers; any other key changes the team's identity, which needs an admin.
 */
export async function patchApiTeam(
  db: Database,
  actor: TeamActor,
  teamId: string,
  body: unknown,
): Promise<ApiResult<ReturnType<typeof teamView>>> {
  if (!isRecord(body)) return bad("validation_failed", "Send a JSON object.");
  const unknown = Object.keys(body).filter((key) => !FORM_KEYS.has(key));
  if (unknown.length) return bad("validation_failed", "Invalid body.", unknown.map((path) => ({ path, issue: "Unknown field" })));
  return guarded(async () => {
    if (!validId(teamId)) return bad("not_found", NO_TEAM);
    const current = await getTeam(db, actor, teamId);
    const stored = {
      name: current.name,
      slug: current.slug,
      logoUrl: current.logoUrl,
      brandColor: current.brandColor,
      bookingLimits: current.bookingLimits,
      durationLimits: current.durationLimits,
      isPrivate: current.isPrivate,
    };
    const parsed = teamFormSchema.safeParse({ ...stored, ...body });
    if (!parsed.success) return invalid(parsed.error);
    const limitsOnly = Object.keys(body).every((key) => LIMIT_KEYS.has(key));
    if (limitsOnly) {
      const { bookingLimits = current.bookingLimits, durationLimits = current.durationLimits } = parsed.data;
      await updateTeamLimits(db, actor, teamId, { bookingLimits, durationLimits });
    } else await updateTeam(db, actor, teamId, parsed.data);
    return good(teamView(await getTeam(db, actor, teamId)));
  });
}

export function deleteApiTeam(db: Database, actor: TeamActor, teamId: string, now: number): Promise<ApiResult<null>> {
  return guarded(async () => {
    if (!validId(teamId)) return bad("not_found", NO_TEAM);
    await deleteTeam(db, actor, teamId, now);
    return good(null);
  });
}

// ---------------------------------------------------------------------------- members

export function listApiMembers(db: Database, actor: TeamActor, teamId: string) {
  return guarded(async () =>
    validId(teamId) ? good((await listMembers(db, actor, teamId)).map(memberView)) : bad("not_found", NO_TEAM),
  );
}

export async function patchApiMember(
  db: Database,
  actor: TeamActor,
  teamId: string,
  userId: string,
  body: unknown,
): Promise<ApiResult<ReturnType<typeof memberView>>> {
  return guarded(async () => {
    if (!validId(teamId) || !validId(userId)) return bad("not_found", NO_TEAM);
    // Who may ask comes before what was asked: anyone but an admin gets 403 or 404, whatever the body.
    await requireTeam(db, actor, teamId, "admin");
    const parsed = memberPatchBody.safeParse(body);
    if (!parsed.success) return invalid(parsed.error);
    await setManager(db, actor, teamId, userId, parsed.data.isManager);
    const changed = (await membersOf(db, teamId)).find((m) => m.userId === userId);
    return changed ? good(memberView(changed)) : bad("not_found", "No such member of this team.");
  });
}

/** Follow-ups run in the removal transaction, as `removeMemberAction` does: emails and calendar moves go through the booking job. */
const bookingJob = (event: "cancelled" | "reassigned") => async (tx: Tx, row: { id: string }, previousOrganizerId?: string) => {
  await enqueue("bookingProcess", { bookingId: row.id, event, ...(previousOrganizerId && { previousOrganizerId }) }, { db: fromDrizzle(tx, sql) });
};

/**
 * Removes a member (admins); their future team bookings are reassigned or cancelled, as
 * `futureBookings` (the raw query value, default reassign) says. Who may ask is checked first.
 */
export function deleteApiMember(
  db: Database,
  actor: TeamActor,
  teamId: string,
  userId: string,
  futureBookings: string | undefined,
  now: number,
): Promise<ApiResult<{ cancelled: number; reassigned: number }>> {
  return guarded(async () => {
    if (!validId(teamId) || !validId(userId)) return bad("not_found", NO_TEAM);
    await requireTeam(db, actor, teamId, "admin");
    const query = removeQuery.safeParse({ futureBookings });
    if (!query.success) return bad("validation_failed", "futureBookings must be reassign or cancel.", [{ path: "futureBookings", issue: "Use reassign or cancel" }]);
    const result = await removeMember(db, { actorId: actor, teamId, userId, futureBookings: query.data.futureBookings, now }, { onCancelled: bookingJob("cancelled"), onReassigned: bookingJob("reassigned") });
    return good(result);
  });
}

// ---------------------------------------------------------------------------- invitations

export function listApiInvitations(db: Database, actor: TeamActor, teamId: string) {
  return guarded(async () =>
    validId(teamId) ? good((await listInvitations(db, actor, teamId)).map(invitationView)) : bad("not_found", NO_TEAM),
  );
}

/** Through the rate-limited `inviteMember`, then the same email the dashboard sends. */
export async function createApiInvitation(
  db: Database,
  deps: { cipher: Cipher; env: Env },
  actor: TeamActor,
  teamId: string,
  body: unknown,
  now: number,
): Promise<ApiResult<ReturnType<typeof invitationView>>> {
  return guarded(async () => {
    if (!validId(teamId)) return bad("not_found", NO_TEAM);
    await requireTeam(db, actor, teamId, "admin");
    const parsed = invitationBody.safeParse(body);
    if (!parsed.success) return invalid(parsed.error);
    const invite = await inviteMember(db, actor, teamId, parsed.data, now);
    await enqueue("emailSend", sealEmail(deps.cipher, invitationEmail({ ...(await organizationEnv(db, deps.env)), appUrl: await organizationAppUrl() }, invite, parsed.data.email)));
    const [row] = await db.select().from(teamInvitation).where(eq(teamInvitation.id, invite.invitationId));
    return good(invitationView(row));
  });
}

export function deleteApiInvitation(
  db: Database,
  actor: TeamActor,
  teamId: string,
  invitationId: string,
): Promise<ApiResult<null>> {
  return guarded(async () => {
    if (!validId(teamId) || !validId(invitationId)) return bad("not_found", NO_TEAM);
    await cancelInvitation(db, actor, teamId, invitationId);
    return good(null);
  });
}
