"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { TeamError } from "@/features/teams/server/access";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { scheduleFormSchema } from "../schemas";
import { createTeamSchedule, deleteTeamSchedule, updateTeamSchedule } from "./team-schedules";
import { sessionActor } from "@/features/teams/server/actor";

/** Server actions for common team schedules (TEAM-016). Authentication here; roles are checked in the service. */

const MESSAGES: Partial<Record<TeamError["code"], string>> = {
  NOT_FOUND: "This schedule no longer exists.",
  FORBIDDEN: "Your role in this team doesn't allow that.",
};

async function run(fn: () => Promise<void>, success: string): Promise<ActionState> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof TeamError) return { status: "error", message: MESSAGES[error.code] ?? "This team or item no longer exists." };
    throw error;
  }
  invalidatePublicContext();
  return { status: "success", message: success };
}

export async function createTeamScheduleAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, scheduleFormSchema);
  if (!parsed.ok) return parsed.state;
  const state = await run(
    async () => void (await createTeamSchedule(getDb(), sessionActor(user), teamId, parsed.data)),
    "Schedule created.",
  );
  revalidatePath(`/teams/${teamId}`);
  return state;
}

export async function saveTeamScheduleAction(teamId: string, id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, scheduleFormSchema);
  if (!parsed.ok) return parsed.state;
  const state = await run(
    () => updateTeamSchedule(getDb(), sessionActor(user), teamId, id, parsed.data),
    "Schedule saved.",
  );
  revalidatePath(`/teams/${teamId}`);
  return state;
}

export async function deleteTeamScheduleAction(teamId: string, id: string): Promise<ActionState> {
  const user = await requireUser();
  const state = await run(() => deleteTeamSchedule(getDb(), sessionActor(user), teamId, id), "Schedule deleted.");
  revalidatePath(`/teams/${teamId}`);
  return state;
}
