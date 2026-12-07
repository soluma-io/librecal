import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { cachedExternalBusyFor } from "@/features/calendars/server/runtime";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { teamTarget } from "@/features/embed/targets";
import { AvailabilityGrid } from "@/features/teams/components/availability-grid";
import { TeamActionsMenu } from "@/features/teams/components/members-panel";
import { TeamTitle, TeamViewRow } from "@/features/teams/components/team-cards";
import { atLeast } from "@/features/teams/roles";
import { removeMemberAction } from "@/features/teams/server/actions";
import { teamAvailability } from "@/features/teams/server/availability";
import { orNotFound } from "@/features/teams/server/load";
import { getTeam } from "@/features/teams/server/service";
import { requireUser } from "@/lib/auth/session";
import { addDays, formatDate, isValidTimeZone, localDateOf, parseDate, wallToUtc, weekdayOf } from "@/lib/availability/tz";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teams.meta");
  return { title: t("availability") };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** TEAM-010: members' working hours and busy blocks for a day or a week, in the viewer's zone. The team page's Availability tab. */
export default async function TeamAvailabilityPage({ params, searchParams }: PageProps<"/teams/[id]/availability">) {
  const { id } = await params;
  const query = await searchParams;
  const t = await getTranslations("teams.availability");
  const user = await requireUser();
  const db = getDb();
  const team = await orNotFound(getTeam(db, sessionActor(user), id));
  const timeZone = user.timeZone && isValidTimeZone(user.timeZone) ? user.timeZone : "UTC";
  const view = one(query.view) === "day" ? "day" : "week";
  const requested = one(query.date);
  let day = localDateOf(requestTime(), timeZone);
  if (requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)) {
    try {
      day = parseDate(requested);
    } catch {
      // keep today
    }
  }
  const first = view === "week" ? addDays(day, -((weekdayOf(day) + 6) % 7)) : day; // weeks start on Monday
  const days = view === "week" ? 7 : 1;
  const window = { start: wallToUtc(first, 0, timeZone), end: wallToUtc(addDays(first, days), 0, timeZone) };
  const members = await teamAvailability(db, sessionActor(user), id, window, (userId) =>
    cachedExternalBusyFor({ id: userId, timeZone }, ""),
  );
  const link = (d: string, v: string) => `/teams/${id}/availability?view=${v}&date=${d}`;

  const appUrl = getEnv().APP_URL.replace(/\/$/, "");
  const base = `/teams/${id}/availability`;
  const embed = teamTarget({ slug: team.slug, name: team.name });
  const embedParams = new URLSearchParams({ view, date: formatDate(day) });
  const embedOpen = one(query.embed) === `team:${id}` && embed;
  const sheet = embedOpen ? <EmbedSheet target={embed} closeHref={`${base}?${embedParams}`} /> : null;

  const segment = (v: "day" | "week", label: string) => (
    <Link
      aria-current={view === v ? "page" : undefined}
      href={link(formatDate(day), v)}
      className="flex h-7 items-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
    >
      {label}
    </Link>
  );

  return (
    <ShellView sheet={sheet}>
      <PageHeader
        className="-mb-4"
        icon="teams"
        title={<TeamTitle name={team.name} logoUrl={team.logoUrl} />}
        actions={
          <TeamActionsMenu
            teamName={team.name}
            publicUrl={`${appUrl}/team/${team.slug}`}
            embedHref={embed ? `${base}?${embedParams}&embed=team:${id}` : null}
            selfId={user.id}
            leave={removeMemberAction.bind(null, id)}
          />
        }
      />
      <TeamViewRow teamId={id} current="availability" admin={atLeast(team.role, "admin")} role={team.role}>
        <nav aria-label={t("period")} className="ml-2 flex shrink-0 items-center gap-1 border-l border-border pl-3">
          <Button asChild variant="outline" size="bar">
            <Link href={link(formatDate(addDays(first, -days)), view)}>
              <ChevronLeft aria-hidden />
              {t("previous")}
            </Link>
          </Button>
          <Button asChild variant="outline" size="bar">
            <Link href={link(formatDate(addDays(first, days)), view)}>
              {t("next")}
              <ChevronRight aria-hidden />
            </Link>
          </Button>
          <span className="ml-2 flex items-center gap-0.5">
            {segment("day", t("day"))}
            {segment("week", t("week"))}
          </span>
        </nav>
      </TeamViewRow>
      <p className="text-xs text-muted-foreground">
        {t("intro", { team: team.name, zone: timeZone.replaceAll("_", " ") })}
      </p>
      <AvailabilityGrid members={members} firstDay={first} days={days} timeZone={timeZone} />
    </ShellView>
  );
}
