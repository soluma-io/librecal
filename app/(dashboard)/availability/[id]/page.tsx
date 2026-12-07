import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { ScheduleEditor } from "@/features/schedules/components/schedule-editor";
import { loadScheduleCards } from "@/features/schedules/server/usage";
import { listTimeZones } from "@/features/settings/schemas";
import { requireUser } from "@/lib/auth/session";
import { deleteSchedulePageAction, saveSchedulePageAction, setDefaultSchedulePageAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("availability.page");
  return { title: t("editTitle") };
}

/**
 * One schedule's page, as a configuration page under Availability. The new-schedule panel opens
 * from the list now: an older `?sheet=new` here goes there.
 */
export default async function SchedulePage({ params, searchParams }: PageProps<"/availability/[id]">) {
  const [{ id }, { sheet }] = await Promise.all([params, searchParams]);
  if (sheet === "new") redirect("/availability?sheet=new");
  const user = await requireUser();
  const weekStart = user.weekStart ?? 1;
  const schedule = (await loadScheduleCards(getDb(), user.id, weekStart)).find((s) => s.id === id);
  if (!schedule) notFound();
  const { name, timeZone, rules, overrides } = schedule;

  return (
    <ScheduleEditor
      // Remount on a different schedule so the editor starts from its saved state.
      key={schedule.id}
      initial={{ name, timeZone, rules, overrides }}
      isDefault={schedule.isDefault}
      timeZones={listTimeZones()}
      weekStart={weekStart}
      eventTypeCount={schedule.eventTypeCount}
      action={saveSchedulePageAction.bind(null, schedule.id)}
      setDefault={setDefaultSchedulePageAction.bind(null, schedule.id)}
      remove={deleteSchedulePageAction.bind(null, schedule.id)}
    />
  );
}
