import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { getDb } from "@/db/client";
import { listConnections } from "@/features/calendars/server/connections";
import { EmptyBookings, SetupCard, type SetupStep } from "@/features/dashboard/components/setup-card";
import { StatTiles } from "@/features/dashboard/components/stat-tiles";
import { UpcomingCard } from "@/features/dashboard/components/upcoming-card";
import { dayGroups, stepsLeftText } from "@/features/dashboard/overview";
import { loadDashboard } from "@/features/dashboard/server/overview";
import { listEventTypes } from "@/features/event-types/server/service";
import { getProfile } from "@/features/settings/server/service";
import { getEnv } from "@/lib/env";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";

export const metadata: Metadata = { title: "Home" };

/** Home (ADM-005): a set-up checklist until it is done, then the numbers and the next two days. */
export default async function DashboardPage() {
  const user = await requireUser();
  const db = getDb();
  const now = requestTime();
  const profile = await getProfile(db, user.id);
  const timeZone = profile?.timeZone ?? "UTC";
  const weekStart = profile?.weekStart ?? 1;
  const prefs = { locale: profile?.locale ?? "en", timeZone, hour12: profile?.timeFormat === 12 };

  const [eventTypes, data, connections] = await Promise.all([
    listEventTypes(db, user.id),
    loadDashboard(db, user.id, { now, timeZone, weekStart }),
    listConnections(db, user.id),
  ]);

  const host = getEnv().APP_URL.replace(/\/$/, "").replace(/^https?:\/\//, "");
  const username = profile?.username ?? null;
  const firstName = (profile?.name ?? user.name).split(" ")[0];
  const groups = dayGroups(data.upcoming, now, timeZone);

  const steps: SetupStep[] = [
    { id: "email", done: Boolean(profile?.emailVerified), description: `We sent a link to ${profile?.email ?? user.email}.` },
    { id: "username", done: Boolean(username), description: `Your booking page lives at ${host}/your-name.` },
    { id: "timeZone", done: timeZone !== "UTC" },
    { id: "eventType", done: eventTypes.length > 0, description: "A meeting people can book, like a 30-minute intro call." },
    { id: "calendar", done: connections.length > 0, description: "Busy times block your booking page, and bookings land on your calendar." },
  ];
  const stepsLeft = steps.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader icon="home" title="Home" />
      <ShellView>
        {stepsLeft > 0 && <SetupCard steps={steps} firstName={firstName} stepsLeft={stepsLeftText(stepsLeft)} />}
        <StatTiles today={data.today} data={data} />
        {groups.length > 0 ? <UpcomingCard groups={groups} prefs={prefs} now={now} /> : <EmptyBookings />}
      </ShellView>
    </>
  );
}
