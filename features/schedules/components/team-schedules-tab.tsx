import { getTranslations } from "next-intl/server";
import type { TeamPanel, TeamTabContext } from "@/features/teams/components/team-tabs";
import { listTeamSchedules } from "../server/team-schedules";

/** The team page's Schedules tab: the team's own schedules, by name and time zone. */
export async function teamSchedulesTab({ db, actor, team }: TeamTabContext): Promise<TeamPanel> {
  const [t, schedules] = await Promise.all([getTranslations("teams.page.schedules"), listTeamSchedules(db, actor, team.id)]);
  if (schedules.length === 0) return { content: <p className="text-sm text-muted-foreground">{t("empty")}</p> };
  return {
    content: (
      <ul aria-label={t("aria")}>
        {schedules.map((s) => (
          <li key={s.id} className="grid min-h-8 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border px-2 py-1.5 text-sm">
            <span className="truncate" title={s.name}>{s.name}</span>
            <span className="truncate text-muted-foreground">{s.timeZone.replaceAll("_", " ")}</span>
          </li>
        ))}
      </ul>
    ),
  };
}
