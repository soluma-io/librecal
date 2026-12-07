import { and, asc, eq } from "drizzle-orm";
import type { Database, DbOrTx } from "@/db/client";
import { type eventType, schedule } from "@/db/schema";
import { TeamError } from "@/features/teams/server/access";
import { type TeamActor, requireTeamFor } from "@/features/teams/server/actor";
import { newId } from "@/lib/ids";
import type { ScheduleForm } from "../schemas";
import { getTeamScheduleView, type ScheduleSummary, type ScheduleView, writeRules } from "./service";

/**
 * Common team schedules (TEAM-016). A team event type whose `scheduleId` points at one of these
 * uses it for every host; each host's own bookings and calendars still block them. Admins and the
 * team's managers manage them.
 */

export async function listTeamSchedules(db: Database, actor: TeamActor, teamId: string): Promise<ScheduleSummary[]> {
  await requireTeamFor(db, actor, teamId, "manage");
  return db
    .select({ id: schedule.id, name: schedule.name, timeZone: schedule.timeZone, isDefault: schedule.isDefault })
    .from(schedule)
    .where(eq(schedule.teamId, teamId))
    .orderBy(asc(schedule.createdAt));
}

export async function getTeamSchedule(
  db: Database,
  actor: TeamActor,
  teamId: string,
  id: string,
): Promise<ScheduleView> {
  await requireTeamFor(db, actor, teamId, "manage");
  const view = await getTeamScheduleView(db, teamId, id);
  if (!view) throw new TeamError("NOT_FOUND");
  return view;
}

export async function createTeamSchedule(
  db: Database,
  actor: TeamActor,
  teamId: string,
  input: ScheduleForm,
): Promise<string> {
  await requireTeamFor(db, actor, teamId, "manage");
  const id = newId();
  await db.transaction(async (tx) => {
    await tx.insert(schedule).values({ id, teamId, name: input.name, timeZone: input.timeZone, isDefault: false });
    await writeRules(tx, id, input);
  });
  return id;
}

export async function updateTeamSchedule(
  db: Database,
  actor: TeamActor,
  teamId: string,
  id: string,
  input: ScheduleForm,
): Promise<void> {
  await requireTeamFor(db, actor, teamId, "manage");
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(schedule)
      .set({ name: input.name, timeZone: input.timeZone })
      .where(and(eq(schedule.id, id), eq(schedule.teamId, teamId)))
      .returning({ id: schedule.id });
    if (!updated.length) throw new TeamError("NOT_FOUND");
    await writeRules(tx, id, input);
  });
}

/** Event types using it go back to each host's own hours (the column is set null on delete). */
export async function deleteTeamSchedule(db: Database, actor: TeamActor, teamId: string, id: string): Promise<void> {
  await requireTeamFor(db, actor, teamId, "manage");
  const deleted = await db.delete(schedule).where(and(eq(schedule.id, id), eq(schedule.teamId, teamId))).returning({ id: schedule.id });
  if (!deleted.length) throw new TeamError("NOT_FOUND");
}

/** The common schedule of a team event type, or null when each host's own hours apply. */
export async function scheduleForTeamEventType(
  db: DbOrTx,
  et: Pick<typeof eventType.$inferSelect, "teamId" | "scheduleId">,
): Promise<ScheduleView | null> {
  if (!et.teamId || !et.scheduleId) return null;
  return getTeamScheduleView(db, et.teamId, et.scheduleId);
}
