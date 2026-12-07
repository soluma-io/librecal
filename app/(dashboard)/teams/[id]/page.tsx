import { ChevronDown, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CONFIG_COLUMN_CLASS } from "@/components/config-page";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getDb } from "@/db/client";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { teamEventTypeTarget, teamTarget } from "@/features/embed/targets";
import { durationsOf } from "@/features/event-types/server/service";
import { InviteSheet, MembersPanel, TeamActionsMenu } from "@/features/teams/components/members-panel";
import { TeamTitle, TeamTypeRows, type TeamTab, TeamViewRow } from "@/features/teams/components/team-cards";
import { TeamSettings } from "@/features/teams/components/team-settings";
import { hostsSummary, todayWindow } from "@/features/teams/overview";
import { atLeast } from "@/features/teams/roles";
import { SCHEDULING_TYPES } from "@/features/teams/schemas";
import {
  cancelInvitationAction,
  changeRoleAction,
  deleteTeamAction,
  inviteMemberAction,
  removeMemberAction,
  toggleTeamEventTypeAction,
  updateTeamAction,
} from "@/features/teams/server/actions";
import { listTeamEventTypes } from "@/features/teams/server/event-types";
import { orNotFound } from "@/features/teams/server/load";
import { loadMemberActivity } from "@/features/teams/server/overview";
import { getTeam, listInvitations, listMembers } from "@/features/teams/server/service";
import { weekWindow } from "@/features/dashboard/overview";
import { TeamWebhooksPanel } from "@/features/webhooks/components/team-webhooks-panel";
import { WorkflowsPanel } from "@/features/workflows/components/workflows-panel";
import { listTeamWorkflows } from "@/features/workflows/server/service";
import { requireUser } from "@/lib/auth/session";
import { isValidTimeZone } from "@/lib/availability/tz";
import { requestTime } from "@/lib/clock";
import { cn } from "@/lib/cn";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teams.meta");
  return { title: t("team") };
}

const TABS = ["types", "members", "availability", "workflows", "webhooks", "settings"] as const satisfies readonly TeamTab[];
const ADMIN_TABS: readonly TeamTab[] = ["workflows", "webhooks", "settings"];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Team page (TEAM-001…008, NTF-007): the top bar names the team, the view row holds the tabs
 * (`?tab=`, default Event types), each tab's one primary action sits in the bar. What's shown
 * follows the role; the server re-checks everything.
 */
export default async function TeamPage({ params, searchParams }: PageProps<"/teams/[id]">) {
  const { id } = await params;
  const query = await searchParams;
  const t = await getTranslations("teams");
  const user = await requireUser();
  const db = getDb();
  const team = await orNotFound(getTeam(db, sessionActor(user), id));
  const admin = atLeast(team.role, "admin");
  const requested = TABS.find((tabName) => tabName === first(query.tab)) ?? "types";
  if (requested === "availability") redirect(`/teams/${id}/availability`);
  const tab: TeamTab = ADMIN_TABS.includes(requested) && !admin ? "types" : requested;

  const appUrl = getEnv().APP_URL.replace(/\/$/, "");
  const base = `/teams/${id}`;
  const tabHref = tab === "types" ? base : `${base}?tab=${tab}`;
  const withParam = (key: string, value: string) => `${base}?${new URLSearchParams({ ...(tab === "types" ? {} : { tab }), [key]: value })}`;
  const teamEmbed = teamTarget({ slug: team.slug, name: team.name });

  const eventTypes = tab === "types" ? await listTeamEventTypes(db, sessionActor(user), id) : [];
  const embeds = new Map(
    eventTypes.map((et) => [
      et.id,
      teamEventTypeTarget(team.slug, { slug: et.slug, title: et.title, durations: durationsOf(et), schedulingType: et.schedulingType }),
    ]),
  );
  const embedParam = first(query.embed);
  const embedTarget = embedParam === `team:${id}` ? teamEmbed : tab === "types" ? (embeds.get(embedParam?.replace("teamEventType:", "") ?? "") ?? null) : null;
  const embedOpen = embedTarget && (embedParam === `team:${id}` || embedParam?.startsWith("teamEventType:"));
  const sheet = embedOpen ? (
    <EmbedSheet target={embedTarget} closeHref={tabHref} />
  ) : tab === "members" && admin && first(query.sheet) === "invite" ? (
    <InviteSheet action={inviteMemberAction.bind(null, id)} closeHref={tabHref} />
  ) : null;

  const typeRows = eventTypes.map((et) => {
    const total = et.hosts.length;
    const kind = et.schedulingType ?? "collective";
    const hosts = hostsSummary({ assignAll: et.assignAllTeamMembers, hosts: et.hosts, roundRobin: kind === "round_robin" });
    return {
      id: et.id,
      title: et.title,
      slug: et.slug,
      enabled: et.enabled,
      schedulingType: kind,
      hostsLine: hosts.key === "types.hostsAll" ? t(hosts.key) : t(hosts.key, hosts.values),
      noHosts: kind !== "managed" && total === 0 && !et.assignAllTeamMembers,
      embeddable: embeds.get(et.id) != null,
    };
  });

  let membersTab = null;
  if (tab === "members") {
    const now = requestTime();
    const timeZone = user.timeZone && isValidTimeZone(user.timeZone) ? user.timeZone : "UTC";
    const [members, invitations, activity] = await Promise.all([
      listMembers(db, sessionActor(user), id),
      admin ? listInvitations(db, sessionActor(user), id) : [],
      admin
        ? loadMemberActivity(db, sessionActor(user), id, {
            today: todayWindow(now, timeZone),
            week: weekWindow(now, timeZone, user.weekStart ?? 1),
          })
        : [],
    ]);
    const counts = new Map(activity.map((a) => [a.userId, a]));
    membersTab = (
      <MembersPanel
        members={members.map((m) => ({ userId: m.userId, name: m.name, email: m.email, role: m.role, today: counts.get(m.userId)?.today, week: counts.get(m.userId)?.week }))}
        invitations={invitations.map((i) => ({ id: i.id, email: i.email, role: i.role, expires: i.expiresAt.toISOString().slice(0, 10) }))}
        selfId={user.id}
        canManage={admin}
        actions={{ changeRole: changeRoleAction.bind(null, id), remove: removeMemberAction.bind(null, id), cancelInvitation: cancelInvitationAction.bind(null, id) }}
      />
    );
  }

  const workflows = tab === "workflows" ? await listTeamWorkflows(db, sessionActor(user), id) : [];

  const primary =
    tab === "types" && admin ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="bar">
            <Plus aria-hidden />
            <BarLabel>{t("types.newEventType")}</BarLabel>
            <ChevronDown aria-hidden className="max-medium:hidden" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {SCHEDULING_TYPES.map((kind) => (
            <DropdownMenuItem key={kind} asChild>
              <Link href={`${base}/event-types/new?type=${kind}`}>{t(`kinds.${kind}`)}</Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : tab === "members" && admin ? (
      <Button size="bar" asChild>
        <Link href={withParam("sheet", "invite")} scroll={false}>
          <Plus aria-hidden />
          <BarLabel>{t("tabs.invite")}</BarLabel>
        </Link>
      </Button>
    ) : tab === "workflows" ? (
      <Button size="bar" asChild>
        <Link href={withParam("workflow", "new")} scroll={false}>
          <Plus aria-hidden />
          <BarLabel>{t("tabs.newWorkflow")}</BarLabel>
        </Link>
      </Button>
    ) : tab === "webhooks" ? (
      <Button size="bar" asChild>
        <Link href={withParam("webhook", "new")} scroll={false}>
          <Plus aria-hidden />
          <BarLabel>{t("tabs.newWebhook")}</BarLabel>
        </Link>
      </Button>
    ) : null;

  return (
    <ShellView sheet={sheet}>
      <PageHeader
        className="-mb-4"
        icon="teams"
        title={<TeamTitle name={team.name} logoUrl={team.logoUrl} />}
        actions={
          <>
            {primary}
            <TeamActionsMenu
              teamName={team.name}
              publicUrl={`${appUrl}/team/${team.slug}`}
              embedHref={teamEmbed ? withParam("embed", `team:${id}`) : null}
              selfId={user.id}
              leave={removeMemberAction.bind(null, id)}
            />
          </>
        }
      />
      <TeamViewRow teamId={id} current={tab} admin={admin} role={team.role} />

      {tab === "types" && (
        <TeamTypeRows
          teamId={id}
          teamSlug={team.slug}
          appUrl={appUrl}
          rows={typeRows}
          canManage={admin}
          toggle={toggleTeamEventTypeAction}
          embedBase={withParam("embed", "teamEventType:")}
        />
      )}

      {membersTab}

      {tab === "workflows" && (
        <WorkflowsPanel
          scope={{ kind: "team", id }}
          workflows={workflows.map(({ id: wid, name, trigger, offsetMinutes, recipient, address, subject, body, enabled, isDefault }) => ({
            id: wid,
            name,
            trigger,
            offsetMinutes,
            recipient,
            address,
            subject,
            body,
            enabled,
            isDefault,
          }))}
        />
      )}

      {tab === "webhooks" && <TeamWebhooksPanel teamId={id} userId={user.id} webhook={first(query.webhook)} basePath={`${base}?tab=webhooks`} />}

      {tab === "settings" && (
        // A configuration tab (rule 13): one centred column under the team's own bars, saved on change.
        <div className={cn(CONFIG_COLUMN_CLASS, "-mt-4")}>
          <TeamSettings
            initial={{ name: team.name, slug: team.slug, logoUrl: team.logoUrl ?? "", brandColor: team.brandColor ?? "" }}
            update={updateTeamAction.bind(null, id)}
            remove={team.role === "owner" ? deleteTeamAction.bind(null, id) : undefined}
            appUrl={appUrl}
          />
        </div>
      )}
    </ShellView>
  );
}
