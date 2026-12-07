import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ConfigPage } from "@/components/config-page";
import { getDb } from "@/db/client";
import { TeamsList } from "@/features/admin-teams/components/teams-list";
import { listTeams } from "@/features/admin-teams/server/list";
import { listMyTeams } from "@/features/teams/server/service";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("adminTeams"))("title") };
}

/**
 * A manager's Teams (the panel item and the first level of a team page's path): the teams they
 * manage, each row opening the team. An admin runs every team from Administration > Teams; anyone
 * who manages no team gets the 404 page, as on a team's own page.
 */
export default async function ManagedTeamsPage() {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin/teams");
  const db = getDb();
  const managed = (await listMyTeams(db, user.id)).filter((team) => team.isManager).map((team) => team.id);
  if (managed.length === 0) notFound();
  const [t, rows] = await Promise.all([getTranslations("adminTeams"), listTeams(db, { teamIds: managed })]);
  return (
    <ConfigPage crumbs={[{ label: t("title") }]} title={t("title")}>
      <TeamsList rows={rows} managed />
    </ConfigPage>
  );
}
