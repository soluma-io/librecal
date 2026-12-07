import type { Database } from "@/db/client";
import { type TeamActor, mayTeam } from "./actor";
import { listTeamEventTypes, type TeamEventTypeView } from "./event-types";
import { listMyTeams } from "./service";

/**
 * AVL-008 for teams: the collective and round-robin event types a person may troubleshoot (those
 * of the teams they are in and run, as a manager or an admin) with each type's hosts.
 */
export async function troubleshootableTeamEventTypes(
  db: Database,
  viewer: TeamActor,
): Promise<(TeamEventTypeView & { teamName: string })[]> {
  const mine = await listMyTeams(db, viewer.id);
  const teams = (await Promise.all(mine.map(async (t) => ((await mayTeam(db, viewer, t.id, "manage")) ? [t] : [])))).flat();
  const perTeam = await Promise.all(
    teams.map(async (t) => (await listTeamEventTypes(db, viewer, t.id)).filter((et) => et.schedulingType !== "managed").map((et) => ({ ...et, teamName: t.name }))),
  );
  return perTeam.flat();
}
