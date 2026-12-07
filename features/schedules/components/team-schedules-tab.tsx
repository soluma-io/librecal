import { CalendarClock, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection, type Crumb } from "@/components/config-page";
import { BarLabel } from "@/components/page-header";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { Button } from "@/components/ui/button";
import { hoursSummary, workingDaysLabel } from "@/features/dashboard/overview";
import { listTimeZones } from "@/features/settings/schemas";
import {
  type TeamPanel,
  type TeamTabContext,
  type TeamTabId,
  type TeamViewer,
  teamCrumbs,
  teamTabHref,
} from "@/features/teams/components/team-tabs";
import { getTeamScheduleView } from "../server/service";
import { createTeamScheduleAction } from "../server/team-actions";
import { listTeamSchedules } from "../server/team-schedules";
import { NewScheduleForm } from "./new-schedule-form";

/**
 * The team page's Schedules tab, for an admin and the team's managers: the team's own schedules
 * as a rule 14 list, each row opening that schedule's editor; New schedule in the top bar opens
 * the same sheet as a person's own New schedule (`?tab=schedules&schedule=new`).
 */

/** A team schedule's editor. */
export const teamScheduleHref = (teamId: string, id: string) => `/teams/${teamId}/schedules/${id}`;

/** The tab with its New schedule sheet open. */
export const newTeamScheduleHref = (teamId: string) => `${teamTabHref(teamId, "schedules")}&schedule=new`;

/**
 * The top bar of a page under a team's page (a team schedule, a team event type), as PageHeader
 * takes it: the viewer's way to the team (Administration / Teams for an admin, Teams for a
 * manager), the team linking back to the tab the item lives on, then the item when given. The
 * first level names the place (the title); the icon is the Teams item's, the panel item picked.
 */
export async function teamEditorPlace(
  viewer: TeamViewer,
  team: { id: string; name: string },
  tab: TeamTabId,
  item?: string,
): Promise<{ icon: "teams"; title: string; crumbs: Crumb[] }> {
  const t = await getTranslations("teams.page");
  const [first, ...rest]: Crumb[] = [
    ...teamCrumbs(viewer).map((c) => ({ label: t(`crumbs.${c.key}`), href: c.href })),
    { label: team.name, href: teamTabHref(team.id, tab) },
    ...(item === undefined ? [] : [{ label: item }]),
  ];
  return { icon: "teams", title: first!.label, crumbs: rest };
}

export type TeamScheduleRow = { id: string; name: string; timeZone: string; hours: string };

/** Name, Hours, Time zone, the chevron; a phone keeps Name and the chevron. */
const GRID = "grid-cols-[minmax(0,1fr)_16px] medium:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1fr)_16px]";
const WIDE = "max-medium:hidden";

export function TeamSchedulesList({ teamId, rows }: { teamId: string; rows: readonly TeamScheduleRow[] }) {
  const t = useTranslations("teamSchedules.list");
  return (
    <ConfigSection id="team-schedules-heading" title={t("title")} description={t("description")}>
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[{ label: t("columns.name") }, { label: t("columns.hours"), className: WIDE }, { label: t("columns.timeZone"), className: WIDE }, { label: "" }]}
        empty={rows.length ? undefined : t("empty")}
      >
        {rows.map((row) => {
          const zone = row.timeZone.replaceAll("_", " ");
          return (
            <ConfigTableRow key={row.id} grid={GRID} href={teamScheduleHref(teamId, row.id)} label={t("open", { name: row.name })}>
              <ConfigCell title={row.name}>{row.name}</ConfigCell>
              <ConfigCell className={WIDE} title={row.hours}>{row.hours}</ConfigCell>
              <ConfigCell className={`${WIDE} text-muted-foreground`} title={zone}>{zone}</ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
    </ConfigSection>
  );
}

/** The tab's loader: the list, New schedule for the top bar, and its sheet while the address asks for it. */
export async function teamSchedulesTab({ db, actor, team, user, query }: TeamTabContext): Promise<TeamPanel> {
  const schedules = await listTeamSchedules(db, actor, team.id);
  const [t, locale, views] = await Promise.all([
    getTranslations("teamSchedules"),
    getLocale(),
    Promise.all(schedules.map((s) => getTeamScheduleView(db, team.id, s.id))),
  ]);
  const rows = views.flatMap((v) =>
    v
      ? [
          {
            id: v.id,
            name: v.name,
            timeZone: v.timeZone,
            hours: [workingDaysLabel(v.rules, user.weekStart, locale, t("list.noDays")), hoursSummary(v.rules, t("list.hoursVary"))]
              .filter(Boolean)
              .join(" · "),
          },
        ]
      : [],
  );
  const closeHref = teamTabHref(team.id, "schedules");
  return {
    content: <TeamSchedulesList teamId={team.id} rows={rows} />,
    actions: {
      "new-schedule": (
        <Button size="bar" asChild>
          <Link href={newTeamScheduleHref(team.id)} scroll={false}>
            <Plus aria-hidden />
            <BarLabel>{t("newSchedule")}</BarLabel>
          </Link>
        </Button>
      ),
    },
    sheet:
      query.schedule === "new" ? (
        <ShellSheet
          icon={CalendarClock}
          title={t("newSchedule")}
          closeHref={closeHref}
          footer={{ action: <SheetAction form="new-team-schedule-form">{t("create")}</SheetAction> }}
        >
          <NewScheduleForm
            id="new-team-schedule-form"
            action={createTeamScheduleAction.bind(null, team.id)}
            timeZones={listTimeZones()}
            defaultTimeZone={user.timeZone}
          />
        </ShellSheet>
      ) : undefined,
  };
}
