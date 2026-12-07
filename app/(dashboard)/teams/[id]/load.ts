import type { Database } from "@/db/client";
import type { TeamViewer } from "@/features/teams/components/team-tabs";
import { isAdmin, type TeamActor } from "@/features/teams/server/actor";
import { getTeam, type TeamRow } from "@/features/teams/server/service";

/**
 * Who may open a team's page, and as whom. An admin opens any team, in it or not; a manager opens
 * the teams they manage. Anyone else is refused as `getTeam` refuses them: NOT_FOUND when not in
 * the team, FORBIDDEN when in it without managing it (both drawn as the 404 page).
 */
export async function loadTeamPage(db: Database, actor: TeamActor, teamId: string): Promise<{ team: TeamRow; viewer: TeamViewer }> {
  const { role: _role, isManager, inTeam, ...team } = await getTeam(db, actor, teamId);
  return { team, viewer: { admin: isAdmin(actor), manager: isManager, inTeam } };
}
