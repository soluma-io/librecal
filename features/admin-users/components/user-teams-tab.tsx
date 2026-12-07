"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfigCell, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";

export type UserTeam = { id: string; name: string; isManager: boolean };

/** Team, Manager, the chevron; the same on a phone, where the Manager column narrows. */
const GRID = "grid-cols-[minmax(0,1fr)_64px_16px] medium:grid-cols-[minmax(0,1fr)_100px_16px]";

/**
 * A user's Teams tab: the teams they are in, by name, a check under Manager where they manage the
 * team. A row opens the team's page. Who is in a team and who manages it is changed there, on its
 * Members tab.
 */
export function UserTeamsTab({ name, teams }: { name: string; teams: readonly UserTeam[] }) {
  const t = useTranslations("admin.user.teams");
  return (
    <ConfigSection id="teams-heading" title={t("title")} description={t("description", { name })}>
      <ConfigTable
        label={t("tableLabel", { name })}
        grid={GRID}
        columns={[{ label: t("columns.team") }, { label: t("columns.manager") }, { label: "" }]}
        empty={teams.length ? undefined : t("empty", { name })}
      >
        {teams.map((team) => (
          <ConfigTableRow key={team.id} grid={GRID} href={`/teams/${team.id}`} label={t("open", { team: team.name })} data-testid={`user-team-${team.id}`}>
            <ConfigCell title={team.name}>{team.name}</ConfigCell>
            <ConfigCell>
              {team.isManager && (
                <span className="inline-flex items-center">
                  <Check className="size-4" strokeWidth={2} aria-hidden />
                  <span className="sr-only">{t("manager")}</span>
                </span>
              )}
            </ConfigCell>
          </ConfigTableRow>
        ))}
      </ConfigTable>
    </ConfigSection>
  );
}
