import { useTranslations } from "next-intl";
import { ConfigCell, ConfigSearch, ConfigTable, ConfigTableRow, Initials } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import type { AdminTeamRow } from "../server/list";

/** Name, Members, Managers, Event types, Private, the chevron; a phone keeps Name, Members and the chevron. */
const GRID = "grid-cols-[minmax(0,1fr)_72px_16px] medium:grid-cols-[minmax(0,2fr)_72px_minmax(0,1.5fr)_88px_56px_16px]";
const WIDE = "max-medium:hidden";

/**
 * Administration / Teams (rule 14): a search the column's width, then every team as a row that
 * opens the team's page. No Filter and no chips: the list has nothing to filter by but its search.
 * `managed`: a manager's Teams page, the teams they manage (a few, so no search).
 */
export function TeamsList({ rows, query, managed = false }: { rows: AdminTeamRow[]; query?: string; managed?: boolean }) {
  const t = useTranslations("adminTeams.list");
  return (
    <ConfigSection
      id="teams-heading"
      title={managed ? t("managed.title") : t("title")}
      description={managed ? t("managed.description") : t("description")}
    >
      {!managed && <ConfigSearch label={t("searchLabel")} placeholder={t("searchPlaceholder")} defaultValue={query} />}
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[
          { label: t("columns.name") },
          { label: t("columns.members") },
          { label: t("columns.managers"), className: WIDE },
          { label: t("columns.eventTypes"), className: WIDE },
          { label: t("columns.private"), className: WIDE },
          { label: "" },
        ]}
        empty={rows.length ? undefined : query ? t("emptyFiltered") : t("empty")}
      >
        {rows.map((row) => {
          const managers = row.managers.join(", ");
          const path = `/team/${row.slug}`;
          return (
            <ConfigTableRow key={row.id} grid={GRID} href={`/teams/${row.id}`} label={t("open", { name: row.name })} data-testid={`team-row-${row.slug}`}>
              <span role="cell" className="flex min-w-0 items-center gap-2">
                <Initials name={row.name} image={row.logoUrl} />
                <span className="min-w-0 truncate" title={[row.name, path].join(" ")}>
                  {row.name} <span className="text-muted-foreground">{path}</span>
                </span>
              </span>
              <ConfigCell className="tabular-nums">{row.members}</ConfigCell>
              {managers ? (
                <ConfigCell className={WIDE} title={managers}>{managers}</ConfigCell>
              ) : (
                <ConfigCell className={`${WIDE} text-muted-foreground`}>{t("noManagers")}</ConfigCell>
              )}
              <ConfigCell className={`${WIDE} tabular-nums`}>{row.eventTypes}</ConfigCell>
              <ConfigCell className={row.isPrivate ? WIDE : `${WIDE} text-muted-foreground`}>{row.isPrivate ? t("yes") : t("no")}</ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
    </ConfigSection>
  );
}
