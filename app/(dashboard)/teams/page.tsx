import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { weekWindow } from "@/features/dashboard/overview";
import { NewTeamSheet } from "@/features/teams/components/create-team-card";
import { InvitationsList } from "@/features/teams/components/invitations-list";
import { TeamRows } from "@/features/teams/components/team-cards";
import { createTeamAction } from "@/features/teams/server/actions";
import { loadTeamCards } from "@/features/teams/server/overview";
import { listMyInvitations } from "@/features/teams/server/service";
import { isValidTimeZone } from "@/lib/availability/tz";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teams.index");
  return { title: t("title") };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Teams the user belongs to, then the invitations for them (TEAM-001/002). `?tab=invitations`, the
 * panel's Invitations place, shows only the invitations. "+ New team" opens its sheet (`?sheet=new`),
 * an invitation opens its own (`?invite=<id>`).
 */
export default async function TeamsPage({ searchParams }: PageProps<"/teams">) {
  const query = await searchParams;
  const t = await getTranslations("teams.index");
  const user = await requireUser();
  const db = getDb();
  const now = requestTime();
  const timeZone = user.timeZone && isValidTimeZone(user.timeZone) ? user.timeZone : "UTC";
  const week = weekWindow(now, timeZone, user.weekStart ?? 1);
  const [teams, invitations] = await Promise.all([
    loadTeamCards(db, sessionActor(user), week),
    listMyInvitations(db, { id: user.id, email: user.email, emailVerified: user.emailVerified }, now),
  ]);
  const onlyInvitations = first(query.tab) === "invitations";
  const base = onlyInvitations ? "/teams?tab=invitations" : "/teams";
  const appUrl = getEnv().APP_URL.replace(/\/$/, "");

  return (
    <ShellView sheet={first(query.sheet) === "new" ? <NewTeamSheet action={createTeamAction} appUrl={appUrl} closeHref={base} /> : null}>
      <PageHeader
        icon="teams"
        title={onlyInvitations ? t("invitations") : t("title")}
        actions={
          <Button size="bar" asChild>
            <Link href={`${base}${onlyInvitations ? "&" : "?"}sheet=new`} scroll={false}>
              <Plus aria-hidden />
              <BarLabel>{t("newTeam")}</BarLabel>
            </Link>
          </Button>
        }
      />
      {!onlyInvitations && (
        teams.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <TeamRows teams={teams} appUrl={appUrl} />
        )
      )}
      <InvitationsList
        invitations={invitations.map((i) => ({
          id: i.id,
          teamName: i.teamName,
          role: i.role,
          inviterName: i.inviterName,
          expires: i.expiresAt.toISOString().slice(0, 10),
        }))}
        base={base}
        openId={first(query.invite)}
      />
      {onlyInvitations && invitations.length === 0 && <p className="text-sm text-muted-foreground">{t("noInvitations")}</p>}
    </ShellView>
  );
}
