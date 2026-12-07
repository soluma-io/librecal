import type { DbOrTx } from "@/db/client";
import { requireTeam, TeamError, type TeamActor, type TeamNeed } from "./access";

/**
 * Who acts on a team. Services take a `TeamActor`, never a bare id: the role comes with the
 * request (the session for pages and actions, the app for the API), so a request through an app
 * can never pick up an admin's rights from the account it acts for.
 */
export type { TeamActor };

/** A server admin acting as one (not through an app). */
export const isAdmin = (actor: TeamActor): boolean => actor.role === "admin" && !actor.viaApp;

/** `requireTeam` that hands the actor back. */
export async function requireTeamFor(db: DbOrTx, actor: TeamActor, teamId: string, need: TeamNeed): Promise<TeamActor> {
  await requireTeam(db, actor, teamId, need);
  return actor;
}

/** Whether the actor passes `need` on the team, without throwing. */
export async function mayTeam(db: DbOrTx, actor: TeamActor, teamId: string, need: TeamNeed): Promise<boolean> {
  try {
    await requireTeam(db, actor, teamId, need);
    return true;
  } catch (error) {
    if (error instanceof TeamError) return false;
    throw error;
  }
}

/** The signed-in person of a page or server action, with the server role their session carries. */
export const sessionActor = (person: { id: string; role?: string | null }): TeamActor => ({ id: person.id, role: person.role === "admin" ? "admin" : "user" });
