import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { membership, team } from "@/db/schema";
import { atLeast, type TeamRole } from "../roles";

/**
 * Team authorization (TEAM-003). Every team resource goes through `requireTeam` (what a person
 * may do to a team) or `requireMembership` (whether they are in it) on the server; the UI hiding
 * a button is never the check. People with no right to see the team get NOT_FOUND (a team's
 * private resources don't reveal that they exist), team members without the needed right FORBIDDEN.
 * `requireTeamRole` stays until the member roles are dropped.
 */

export { atLeast, TEAM_ROLES, type TeamRole } from "../roles";

export type TeamErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "SLUG_TAKEN"
  | "LAST_OWNER"
  | "ALREADY_MEMBER"
  | "INVITATION_NOT_FOUND"
  | "MEMBER_NOT_FOUND"
  | "NOT_A_HOST"
  | "EMAIL_NOT_VERIFIED"
  | "RATE_LIMITED";

export class TeamError extends Error {
  constructor(
    public readonly code: TeamErrorCode,
    public readonly detail?: string,
  ) {
    super(code);
    this.name = "TeamError";
  }
}

export async function roleIn(db: DbOrTx, userId: string, teamId: string): Promise<TeamRole | null> {
  const [row] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.teamId, teamId), eq(membership.userId, userId)));
  return row?.role ?? null;
}

/** The caller's role, or throws NOT_FOUND (not a member) / FORBIDDEN (role too low). */
export async function requireTeamRole(db: DbOrTx, userId: string, teamId: string, min: TeamRole): Promise<TeamRole> {
  const role = await roleIn(db, userId, teamId);
  if (!role) throw new TeamError("NOT_FOUND");
  if (!atLeast(role, min)) throw new TeamError("FORBIDDEN");
  return role;
}

/** Who is acting: the account's server role, and whether the request came through an app. */
export type TeamActor = { id: string; role: "admin" | "user"; viaApp?: boolean };

/** `admin`: change who is in the team, its identity and deletion. `manage`: change how it works. */
export type TeamNeed = "admin" | "manage";

/**
 * An admin passes both needs without being in the team, unless the request came through an app:
 * an app never carries admin rights, so its acted-for admin is a member (and a manager only where
 * flagged). A manager of the team passes `manage`. Anyone else: NOT_FOUND when not in the team,
 * FORBIDDEN when in it.
 */
export async function requireTeam(db: DbOrTx, actor: TeamActor, teamId: string, need: TeamNeed): Promise<void> {
  if (actor.role === "admin" && !actor.viaApp) {
    const [found] = await db.select({ id: team.id }).from(team).where(eq(team.id, teamId));
    if (!found) throw new TeamError("NOT_FOUND");
    return;
  }
  const [row] = await db
    .select({ isManager: membership.isManager })
    .from(membership)
    .where(and(eq(membership.teamId, teamId), eq(membership.userId, actor.id)));
  if (!row) throw new TeamError("NOT_FOUND");
  if (need === "admin" || !row.isManager) throw new TeamError("FORBIDDEN");
}

/** "Is in this team", for hosting, slots, booking creation and reassignment; throws NOT_FOUND otherwise. */
export async function requireMembership(db: DbOrTx, userId: string, teamId: string): Promise<void> {
  const [row] = await db
    .select({ userId: membership.userId })
    .from(membership)
    .where(and(eq(membership.teamId, teamId), eq(membership.userId, userId)));
  if (!row) throw new TeamError("NOT_FOUND");
}
