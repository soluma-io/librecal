import "server-only";
import type { Database } from "@/db/client";
import type { TeamActor } from "@/features/teams/server/actor";
import type { MemberValues } from "../schemas";
import { listAttributes, listMemberAttributes } from "../server/service";
import { type AttributeDef, toDef } from "./attribute-draft";

/**
 * What the Members tab needs for its attribute values: the team's attributes in their order and
 * each member's values by user id (a member without values is absent). Needs "manage" on the team.
 */
export async function memberAttributeData(
  db: Database,
  actor: TeamActor,
  teamId: string,
): Promise<{ attributes: AttributeDef[]; valuesByMember: Record<string, MemberValues> }> {
  const [attributes, members] = await Promise.all([listAttributes(db, actor, teamId), listMemberAttributes(db, actor, teamId)]);
  return {
    attributes: attributes.map(toDef),
    valuesByMember: Object.fromEntries(members.filter((m) => m.values.length > 0).map((m) => [m.userId, m.values])),
  };
}
