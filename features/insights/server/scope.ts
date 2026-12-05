import { and, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { membership } from "@/db/schema";
import { requireTeamRole, TeamError } from "@/features/teams/server/access";
import type { InsightsFilter } from "../schemas";

/** Whose bookings an insights request may count (INS-002). */
export type InsightsScope = { kind: "self"; userId: string } | { kind: "team"; teamId: string; memberId: string | null };

/**
 * No team: the actor's own bookings. A team: admins and owners only (members get FORBIDDEN, outsiders
 * NOT_FOUND, as everywhere in `requireTeamRole`), optionally narrowed to one member of that team.
 */
export async function resolveScope(db: Database, actorId: string, filter: InsightsFilter): Promise<InsightsScope> {
  if (!filter.teamId) return { kind: "self", userId: actorId };
  await requireTeamRole(db, actorId, filter.teamId, "admin");
  if (filter.memberId) {
    const [row] = await db
      .select({ userId: membership.userId })
      .from(membership)
      .where(and(eq(membership.teamId, filter.teamId), eq(membership.userId, filter.memberId)));
    if (!row) throw new TeamError("MEMBER_NOT_FOUND");
  }
  return { kind: "team", teamId: filter.teamId, memberId: filter.memberId };
}
