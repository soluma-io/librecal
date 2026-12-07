import { and, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { membership, team } from "@/db/schema";
import type { TeamViewer } from "@/features/teams/components/team-tabs";
import { requireTeam, TeamError, type TeamActor } from "@/features/teams/server/access";
import type { TeamRow } from "@/features/teams/server/service";

/**
 * Who may open a team's page, and as whom. An admin opens any team, in it or not; a manager opens
 * the teams they manage. Anyone else is refused as `requireTeam` refuses them: NOT_FOUND when not
 * in the team, FORBIDDEN when in it without managing it (both drawn as the 404 page).
 */
export async function loadTeamPage(db: Database, actor: TeamActor, teamId: string): Promise<{ team: TeamRow; viewer: TeamViewer }> {
  await requireTeam(db, actor, teamId, "manage");
  const [[row], [mine]] = await Promise.all([
    db.select().from(team).where(eq(team.id, teamId)),
    db.select({ isManager: membership.isManager }).from(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, actor.id))),
  ]);
  if (!row) throw new TeamError("NOT_FOUND");
  const admin = actor.role === "admin" && !actor.viaApp;
  return { team: row, viewer: { admin, manager: mine?.isManager ?? false, inTeam: Boolean(mine) } };
}
