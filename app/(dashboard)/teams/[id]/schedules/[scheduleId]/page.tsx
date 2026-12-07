import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShellView } from "@/components/shell/shell-view";
import { getDb } from "@/db/client";
import { ScheduleEditor } from "@/features/schedules/components/schedule-editor";
import { newTeamScheduleHref } from "@/features/schedules/components/team-schedules-tab";
import { deleteTeamScheduleAction, saveTeamScheduleAction } from "@/features/schedules/server/team-actions";
import { getTeamSchedule } from "@/features/schedules/server/team-schedules";
import { listTimeZones } from "@/features/settings/schemas";
import { teamCrumbs, teamTabHref } from "@/features/teams/components/team-tabs";
import { sessionActor } from "@/features/teams/server/actor";
import { listTeamEventTypes } from "@/features/teams/server/event-types";
import { orNotFound } from "@/features/teams/server/load";
import { requireUser } from "@/lib/auth/session";
import { loadTeamPage } from "../../load";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teamSchedules.meta");
  return { title: t("title") };
}

/**
 * One of a team's own schedules, in the schedule editor's team mode. An admin (in the team or not)
 * and the team's managers open it; anyone else gets the 404 page, as on the team's page. The path
 * reads Administration / Teams / <team> / <schedule> for an admin, Teams / <team> / <schedule> for
 * a manager, the team linking back to its Schedules tab.
 */
export default async function TeamSchedulePage({ params }: PageProps<"/teams/[id]/schedules/[scheduleId]">) {
  const { id, scheduleId } = await params;
  const user = await requireUser();
  const db = getDb();
  const actor = sessionActor(user);
  const { team, viewer } = await orNotFound(loadTeamPage(db, actor, id));
  const [t, tPage, schedule, eventTypes] = await Promise.all([
    getTranslations("teamSchedules"),
    getTranslations("teams.page"),
    orNotFound(getTeamSchedule(db, actor, id, scheduleId)),
    orNotFound(listTeamEventTypes(db, actor, id)),
  ]);
  const [first, ...path] = [
    ...teamCrumbs(viewer).map((c) => ({ label: tPage(`crumbs.${c.key}`), href: c.href })),
    { label: team.name, href: teamTabHref(id, "schedules") },
  ];
  const { name, timeZone, rules, overrides } = schedule;

  return (
    <ShellView>
      <ScheduleEditor
        // Remount on a different schedule so the editor starts from its saved state.
        key={schedule.id}
        initial={{ name, timeZone, rules, overrides }}
        isDefault={false}
        timeZones={listTimeZones()}
        weekStart={user.weekStart ?? 1}
        eventTypeCount={eventTypes.filter((et) => et.scheduleId === schedule.id).length}
        action={saveTeamScheduleAction.bind(null, id, schedule.id)}
        remove={deleteTeamScheduleAction.bind(null, id, schedule.id)}
        team={{ icon: "teams", title: first!.label, crumbs: path, newHref: newTeamScheduleHref(id), deleteBody: t("editor.deleteBody") }}
      />
    </ShellView>
  );
}
