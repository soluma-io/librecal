import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ConfigPage } from "@/components/config-page";
import { BarLabel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { NewTeamSheet } from "@/features/admin-teams/components/new-team-sheet";
import { TeamsList } from "@/features/admin-teams/components/teams-list";
import { listTeams, parseTeamFilter } from "@/features/admin-teams/server/list";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("adminTeams"))("title") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Administration / Teams (rules 14 and 15): one list, so no tab bar. Search; Name, Members,
 * Managers, Event types, Private; a row opens the team's page, which an admin changes without
 * being in the team. "New team" in the top bar opens its sheet (`?sheet=new`).
 */
export default async function TeamsAdminPage({ searchParams }: PageProps<"/admin/teams">) {
  await requireAdmin();
  const params = await searchParams;
  const filter = parseTeamFilter(params);
  const [t, tAdmin, rows] = await Promise.all([getTranslations("adminTeams"), getTranslations("admin"), listTeams(getDb(), filter)]);
  const list = filter.query ? `/admin/teams?${new URLSearchParams({ q: filter.query })}` : "/admin/teams";
  const sheetHref = `${list}${filter.query ? "&" : "?"}sheet=new`;
  return (
    <>
      <ConfigPage
        crumbs={[{ label: tAdmin("crumbs.administration") }, { label: t("title") }]}
        title={t("title")}
        actions={
          <Button size="bar" asChild>
            <Link href={sheetHref} scroll={false}>
              <Plus aria-hidden />
              <BarLabel>{t("newTeam")}</BarLabel>
            </Link>
          </Button>
        }
      >
        <TeamsList rows={rows} query={filter.query} />
      </ConfigPage>
      {one(params.sheet) === "new" && <NewTeamSheet appUrl={getEnv().APP_URL.replace(/\/$/, "")} closeHref={list} />}
    </>
  );
}
