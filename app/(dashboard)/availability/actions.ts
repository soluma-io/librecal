"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { DEFAULT_RULES, scheduleFormSchema } from "@/features/schedules/schemas";
import {
  deleteScheduleAction,
  saveScheduleAction,
  setDefaultScheduleAction,
} from "@/features/schedules/server/actions";
import { createSchedule } from "@/features/schedules/server/service";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";

// The list and the schedule pages show the names and the default, and other pages (event types)
// read the schedules too, so every change refreshes the layout, not only this page.
const refreshPanel = () => revalidatePath("/", "layout");

/** Save in the new-schedule panel: the name and time zone from the form, the usual weekday hours; then the new schedule's page. */
export async function createScheduleFromSheetAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = scheduleFormSchema.safeParse({
    name: formData.get("name"),
    timeZone: formData.get("timeZone"),
    rules: DEFAULT_RULES,
    overrides: [],
  });
  if (!parsed.success) redirect("/availability?sheet=new");
  const id = await createSchedule(getDb(), user.id, parsed.data);
  refreshPanel();
  redirect(`/availability/${id}`);
}

export async function saveSchedulePageAction(id: string, prev: ActionState, formData: FormData): Promise<ActionState> {
  const result = await saveScheduleAction(id, prev, formData);
  if (result.status === "success") refreshPanel();
  return result;
}

export async function setDefaultSchedulePageAction(id: string): Promise<void> {
  await setDefaultScheduleAction(id);
  refreshPanel();
}

export async function deleteSchedulePageAction(id: string): Promise<void> {
  // The original redirects to /availability once the schedule is gone.
  refreshPanel();
  await deleteScheduleAction(id);
}
