import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BarLabel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cachedExternalBusyFor } from "@/features/calendars/server/runtime";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { teamEventTypeTarget } from "@/features/embed/targets";
import { durationsOf } from "@/features/event-types/server/service";
import { AvailabilityGrid } from "@/features/teams/components/availability-grid";
import { TeamTypeRows } from "@/features/teams/components/team-cards";
import { TeamSettings } from "@/features/teams/components/team-settings";
import { type TeamPanel, type TeamTabContext, teamTabHref } from "@/features/teams/components/team-tabs";
import { hostsSummary } from "@/features/teams/overview";
import { SCHEDULING_TYPES } from "@/features/teams/schemas";
import { deleteTeamAction, saveTeamLimitsAction, toggleTeamEventTypeAction, updateTeamAction } from "@/features/teams/server/actions";
import { teamAvailability } from "@/features/teams/server/availability";
import { listTeamEventTypes } from "@/features/teams/server/event-types";
import { WorkflowsPanel } from "@/features/workflows/components/workflows-panel";
import { listTeamWorkflows } from "@/features/workflows/server/service";
import { addDays, formatDate, localDateOf, parseDate, wallToUtc, weekdayOf } from "@/lib/availability/tz";
import { requestTime } from "@/lib/clock";

/** The team page's own tabs: Event types, Availability, Workflows and Settings. */

/** Event types: the team's event types (TEAM-004…008); New event type in the top bar picks the kind. */
export async function eventTypesTab({ db, actor, team, query, appUrl }: TeamTabContext): Promise<TeamPanel> {
  const [t, eventTypes] = await Promise.all([getTranslations("teams"), listTeamEventTypes(db, actor, team.id)]);
  const base = `/teams/${team.id}`;
  const embeds = new Map(
    eventTypes.map((et) => [
      et.id,
      teamEventTypeTarget(team.slug, { slug: et.slug, title: et.title, durations: durationsOf(et), schedulingType: et.schedulingType }),
    ]),
  );
  const embedParam = query.embed;
  const embedTarget = embedParam?.startsWith("teamEventType:") ? (embeds.get(embedParam.slice("teamEventType:".length)) ?? null) : null;
  const rows = eventTypes.map((et) => {
    const kind = et.schedulingType ?? "collective";
    const hosts = hostsSummary({ assignAll: et.assignAllTeamMembers, hosts: et.hosts, roundRobin: kind === "round_robin" });
    return {
      id: et.id,
      title: et.title,
      slug: et.slug,
      enabled: et.enabled,
      schedulingType: kind,
      hostsLine: hosts.key === "types.hostsAll" ? t(hosts.key) : t(hosts.key, hosts.values),
      noHosts: kind !== "managed" && et.hosts.length === 0 && !et.assignAllTeamMembers,
      embeddable: embeds.get(et.id) != null,
    };
  });
  return {
    content: (
      <TeamTypeRows
        teamId={team.id}
        teamSlug={team.slug}
        appUrl={appUrl}
        rows={rows}
        canManage
        toggle={toggleTeamEventTypeAction}
        embedBase={`${base}?embed=teamEventType:`}
      />
    ),
    actions: {
      "new-event-type": (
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
      ),
    },
    sheet: embedTarget ? <EmbedSheet target={embedTarget} closeHref={base} /> : undefined,
  };
}

/** Availability (TEAM-010): the members' working hours and busy time, a day or a week at a time, in the viewer's zone. */
export async function availabilityTab({ db, actor, team, user, query }: TeamTabContext): Promise<TeamPanel> {
  const t = await getTranslations("teams.availability");
  const timeZone = user.timeZone;
  const view = query.view === "day" ? "day" : "week";
  let day = localDateOf(requestTime(), timeZone);
  if (query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date)) {
    try {
      day = parseDate(query.date);
    } catch {
      // keep today
    }
  }
  const first = view === "week" ? addDays(day, -((weekdayOf(day) + 6) % 7)) : day; // weeks start on Monday
  const days = view === "week" ? 7 : 1;
  const window = { start: wallToUtc(first, 0, timeZone), end: wallToUtc(addDays(first, days), 0, timeZone) };
  const members = await teamAvailability(db, actor, team.id, window, (userId) => cachedExternalBusyFor({ id: userId, timeZone }, ""));
  const link = (d: string, v: string) => `${teamTabHref(team.id, "availability")}&view=${v}&date=${d}`;
  const segment = (v: "day" | "week", label: string) => (
    <Link
      aria-current={view === v ? "page" : undefined}
      href={link(formatDate(day), v)}
      scroll={false}
      className="flex h-7 items-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
    >
      {label}
    </Link>
  );
  return {
    content: (
      <section aria-label={t("aria")} className="flex min-w-0 flex-col gap-4">
        <nav aria-label={t("period")} className="flex flex-wrap items-center gap-1">
          <Button asChild variant="outline" size="bar">
            <Link href={link(formatDate(addDays(first, -days)), view)} scroll={false}>
              <ChevronLeft aria-hidden />
              {t("previous")}
            </Link>
          </Button>
          <Button asChild variant="outline" size="bar">
            <Link href={link(formatDate(addDays(first, days)), view)} scroll={false}>
              {t("next")}
              <ChevronRight aria-hidden />
            </Link>
          </Button>
          <span className="ml-auto flex items-center gap-0.5">
            {segment("day", t("day"))}
            {segment("week", t("week"))}
          </span>
        </nav>
        <p className="text-sm text-muted-foreground">{t("intro", { team: team.name, zone: timeZone.replaceAll("_", " ") })}</p>
        <AvailabilityGrid members={members} firstDay={first} days={days} timeZone={timeZone} />
      </section>
    ),
  };
}

/** Workflows (NTF-007): the team's automatic emails; New workflow in the top bar opens its sheet. */
export async function workflowsTab({ db, actor, team }: TeamTabContext): Promise<TeamPanel> {
  const [t, workflows] = await Promise.all([getTranslations("teams.page"), listTeamWorkflows(db, actor, team.id)]);
  return {
    content: (
      <WorkflowsPanel
        scope={{ kind: "team", id: team.id }}
        newInTopBar
        workflows={workflows.map(({ id, name, trigger, offsetMinutes, recipient, address, subject, body, enabled, isDefault }) => ({
          id,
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
    ),
    actions: {
      "new-workflow": (
        <Button size="bar" asChild>
          <Link href={`${teamTabHref(team.id, "workflows")}&workflow=new`} scroll={false}>
            <Plus aria-hidden />
            <BarLabel>{t("newWorkflow")}</BarLabel>
          </Link>
        </Button>
      ),
    },
  };
}

/** Settings: an admin's identity, limits, webhooks link and Danger zone; a manager's limits. */
export async function settingsTab({ viewer, team, appUrl }: TeamTabContext): Promise<TeamPanel> {
  return {
    content: (
      <TeamSettings
        viewer={viewer}
        teamId={team.id}
        identity={{ name: team.name, slug: team.slug, logoUrl: team.logoUrl ?? "", brandColor: team.brandColor ?? "", isPrivate: team.isPrivate }}
        limits={{ bookingLimits: team.bookingLimits, durationLimits: team.durationLimits }}
        update={viewer.admin ? updateTeamAction.bind(null, team.id) : undefined}
        saveLimits={saveTeamLimitsAction.bind(null, team.id)}
        remove={viewer.admin ? deleteTeamAction.bind(null, team.id) : undefined}
        appUrl={appUrl}
      />
    ),
  };
}
