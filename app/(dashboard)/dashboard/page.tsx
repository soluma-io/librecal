import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { getDb } from "@/db/client";
import { listConnections } from "@/features/calendars/server/connections";
import { InvitationsCard } from "@/features/dashboard/components/invitations-card";
import { EmptyBookings, SetupCard, type SetupStep } from "@/features/dashboard/components/setup-card";
import { StatTiles } from "@/features/dashboard/components/stat-tiles";
import { UpcomingCard } from "@/features/dashboard/components/upcoming-card";
import { dayGroups, stepsLeft as stepsLeftMessage } from "@/features/dashboard/overview";
import { loadDashboard } from "@/features/dashboard/server/overview";
import { listEventTypes } from "@/features/event-types/server/service";
import { getProfile } from "@/features/settings/server/service";
import { listMyInvitations } from "@/features/teams/server/service";
import { getEnv } from "@/lib/env";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shell.home");
  return { title: t("title") };
}

/** Home (ADM-005): a set-up checklist until it is done, then the numbers and the next two days. */
export default async function DashboardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = requestTime();
  const profile = await getProfile(db, user.id);
  const timeZone = profile?.timeZone ?? "UTC";
  const weekStart = profile?.weekStart ?? 1;
  const [t, locale] = await Promise.all([getTranslations("shell.home"), getLocale()]);
  const prefs = { locale, timeZone, hour12: profile?.timeFormat === 12 };

  const [eventTypes, data, connections, invitations] = await Promise.all([
    listEventTypes(db, user.id),
    loadDashboard(db, user.id, { now, timeZone, weekStart }),
    listConnections(db, user.id),
    listMyInvitations(db, { id: user.id, email: user.email, emailVerified: user.emailVerified }, now),
  ]);
  const until = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone });

  const host = getEnv().APP_URL.replace(/\/$/, "").replace(/^https?:\/\//, "");
  const username = profile?.username ?? null;
  const firstName = (profile?.name ?? user.name).split(" ")[0];
  const groups = dayGroups(data.upcoming, now, timeZone);

  const steps: SetupStep[] = [
    { id: "email", done: Boolean(profile?.emailVerified), description: t("setup.description.email", { email: profile?.email ?? user.email }) },
    { id: "username", done: Boolean(username), description: t("setup.description.username", { host }) },
    { id: "timeZone", done: timeZone !== "UTC" },
    { id: "eventType", done: eventTypes.length > 0, description: t("setup.description.eventType") },
    { id: "calendar", done: connections.length > 0, description: t("setup.description.calendar") },
  ];
  const stepsLeft = steps.filter((s) => !s.done).length;
  const left = stepsLeftMessage(stepsLeft);

  return (
    <ShellView>
      <PageHeader icon="home" title={t("title")} />
      {/* Only a verified owner of the address sees who invited it where; anyone else gets a count. */}
      <InvitationsCard
        invitations={
          user.emailVerified
            ? invitations.map((i) => ({ id: i.id, teamName: i.teamName, inviterName: i.inviterName, until: until.format(i.expiresAt) }))
            : []
        }
        unverified={user.emailVerified ? 0 : invitations.length}
      />
      {stepsLeft > 0 && <SetupCard steps={steps} firstName={firstName} stepsLeft={t(left.key, left.values)} />}
      <StatTiles today={data.today} data={data} />
      {groups.length > 0 ? <UpcomingCard groups={groups} prefs={prefs} now={now} /> : <EmptyBookings />}
    </ShellView>
  );
}
