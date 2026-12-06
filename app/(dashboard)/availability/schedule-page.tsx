import { Clock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { ShellView } from "@/components/shell/shell-view";
import { getDb } from "@/db/client";
import { NewScheduleForm } from "@/features/schedules/components/new-schedule-form";
import { ScheduleEditor } from "@/features/schedules/components/schedule-editor";
import { ensureDefaultSchedule } from "@/features/schedules/server/service";
import { loadScheduleCards } from "@/features/schedules/server/usage";
import { listTimeZones } from "@/features/settings/schemas";
import { requireUser } from "@/lib/auth/session";
import {
  createScheduleFromSheetAction,
  deleteSchedulePageAction,
  saveSchedulePageAction,
  setDefaultSchedulePageAction,
} from "./actions";

/**
 * One schedule's page: `/availability` shows the default schedule, `/availability/<id>` another.
 * `?sheet=new` opens the new-schedule sheet beside it.
 */
export async function SchedulePage({ id, sheet }: { id?: string; sheet?: string }) {
  const user = await requireUser();
  const t = await getTranslations("availability.newSchedule");
  const db = getDb();
  const weekStart = user.weekStart ?? 1;
  const timeZone = user.timeZone ?? "UTC";
  await ensureDefaultSchedule(db, user.id, timeZone);
  const cards = await loadScheduleCards(db, user.id, weekStart);
  const schedule = id ? cards.find((s) => s.id === id) : (cards.find((s) => s.isDefault) ?? cards[0]);
  if (!schedule) notFound();
  const { name, rules, overrides } = schedule;
  const path = id ? `/availability/${id}` : "/availability";

  return (
    <ShellView
      sheet={
        sheet === "new" && (
          <ShellSheet
            icon={Clock}
            title={t("title")}
            closeHref={path}
            footer={{ action: <SheetAction form="new-schedule-form">{t("create")}</SheetAction> }}
          >
            <NewScheduleForm
              id="new-schedule-form"
              action={createScheduleFromSheetAction}
              timeZones={listTimeZones()}
              defaultTimeZone={timeZone}
            />
          </ShellSheet>
        )
      }
    >
      <ScheduleEditor
        // Remount on a different schedule so the editor starts from its saved state.
        key={schedule.id}
        initial={{ name, timeZone: schedule.timeZone, rules, overrides }}
        isDefault={schedule.isDefault}
        timeZones={listTimeZones()}
        weekStart={weekStart}
        eventTypeCount={schedule.eventTypeCount}
        action={saveSchedulePageAction.bind(null, schedule.id)}
        setDefault={setDefaultSchedulePageAction.bind(null, schedule.id)}
        remove={deleteSchedulePageAction.bind(null, schedule.id)}
      />
    </ShellView>
  );
}
