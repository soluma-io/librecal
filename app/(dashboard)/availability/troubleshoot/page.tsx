import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { TopBarMenu } from "@/components/overflow-menu";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { ViewRow } from "@/components/shell/view-row";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { TroubleshootControls } from "@/features/schedules/components/troubleshoot-controls";
import { getDb } from "@/db/client";
import { explainDay, REASON_LABELS } from "@/features/bookings/server/explain";
import { externalBusyFor } from "@/features/calendars/server/runtime";
import { listEventTypes } from "@/features/event-types/server/service";
import { troubleshootableTeamEventTypes } from "@/features/teams/server/troubleshoot";
import { user as userTable } from "@/db/schema";
import { eq } from "drizzle-orm";
import { formatDate, localDateOf, parseDate } from "@/lib/availability/tz";
import { requireUser } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { requestTime } from "@/lib/clock";
import { formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Availability troubleshooter" };

function validDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    parseDate(value);
    return value;
  } catch {
    return null;
  }
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * AVL-008: why is (or isn't) each time bookable on a given day? For your own event types, and —
 * for team admins — for any host of their teams' event types (without the host's meeting titles).
 */
export default async function TroubleshootPage({ searchParams }: PageProps<"/availability/troubleshoot">) {
  const user = await requireUser();
  const params = await searchParams;
  const db = getDb();
  const [eventTypes, teamTypes] = await Promise.all([listEventTypes(db, user.id), troubleshootableTeamEventTypes(db, user.id)]);
  const now = requestTime();
  const tz = user.timeZone ?? "UTC";
  const date = validDate(params.date) ?? formatDate(localDateOf(now, tz));
  const selected = one(params.eventType);
  const personal = eventTypes.find((e) => e.id === selected);
  const teamType = personal ? undefined : (teamTypes.find((e) => e.id === selected) ?? (eventTypes.length ? undefined : teamTypes[0]));
  const eventType = personal ?? teamType ?? eventTypes[0];
  const me = { id: user.id, name: user.name, email: user.email, username: user.username ?? "", timeZone: tz, locale: user.locale ?? "en", timeFormat: user.timeFormat ?? 24, image: null };
  // Team event types: the chosen host (default: the first), checked against the type's hosts.
  const hosts = teamType?.hosts ?? [];
  const hostRow = hosts.find((h) => h.userId === one(params.host)) ?? hosts[0];
  const [hostUser] = hostRow ? await db.select().from(userTable).where(eq(userTable.id, hostRow.userId)) : [];
  const host = hostUser
    ? { id: hostUser.id, name: hostUser.name, email: hostUser.email, username: hostUser.username ?? "", timeZone: hostUser.timeZone, locale: hostUser.locale, timeFormat: hostUser.timeFormat, image: null }
    : me;
  const isTeam = Boolean(hostRow);
  const result = eventType
    ? await explainDay(db, {
        host,
        eventType,
        date,
        now,
        externalBusy: externalBusyFor(host, eventType.id, Number.POSITIVE_INFINITY),
        ...(isTeam && { scheduleId: hostRow!.scheduleId, revealSources: host.id === user.id }),
      })
    : null;
  const prefs = { locale: user.locale ?? "en", timeZone: result?.timeZone ?? tz, hour12: user.timeFormat === 12 };

  const typeOptions = [
    ...eventTypes.map((et) => ({ id: et.id, label: et.title })),
    ...teamTypes.map((et) => ({ id: et.id, label: `${et.teamName}: ${et.title}` })),
  ];

  return (
    <ShellView>
      <PageHeader
        icon="availability"
        title="Troubleshooter"
        actions={
          <>
            <Button size="bar" variant="outline" asChild>
              <Link href="/availability?sheet=new">
                <Plus aria-hidden />
                <BarLabel>New schedule</BarLabel>
              </Link>
            </Button>
            <TopBarMenu>
              <DropdownMenuItem asChild>
                <Link href="/availability">Open your default schedule</Link>
              </DropdownMenuItem>
            </TopBarMenu>
          </>
        }
      />
      {!eventType ? (
        <p className="py-8 text-center text-muted-foreground">Create an event type first.</p>
      ) : (
        <>
          <ViewRow>
            <TroubleshootControls
              eventTypes={typeOptions}
              eventTypeId={eventType.id}
              hosts={isTeam ? hosts.map((h) => ({ id: h.userId, label: h.name })) : null}
              hostId={isTeam ? host.id : undefined}
              date={date}
              weekStart={user.weekStart ?? 1}
            />
          </ViewRow>
          <section aria-label="Times of the day">
            <h2 className="flex h-8 items-center text-xs font-medium text-muted-foreground">
              {date} · {prefs.timeZone.replaceAll("_", " ")} · {eventType.durationMinutes} min{isTeam ? ` · ${host.name}` : ""}
            </h2>
            <table className="w-full table-fixed border-collapse text-sm">
              <colgroup>
                <col className="w-[120px]" />
                <col className="w-[160px]" />
                <col />
              </colgroup>
              <thead>
                <tr className="h-8 border-b border-border text-left text-xs font-medium text-muted-foreground">
                  <th scope="col" className="px-2 font-medium">Time</th>
                  <th scope="col" className="px-2 font-medium">Status</th>
                  <th scope="col" className="px-2 font-medium">Because of</th>
                </tr>
              </thead>
              <tbody>
                {result?.slots.map((s) => {
                  const offered = s.status === "available";
                  const reason = s.status === "available" ? undefined : REASON_LABELS[s.status];
                  return (
                    <tr key={s.start} className="h-8 border-b border-border">
                      <td className="px-2 tabular-nums">
                        {formatTime(s.start, prefs)} – {formatTime(s.end, prefs)}
                      </td>
                      <td className={cn("px-2", !offered && "text-muted-foreground")}>
                        {offered ? "Offered" : "Not offered"}
                        {offered && s.seatsRemaining !== undefined && (
                          <span className="text-muted-foreground"> ({s.seatsRemaining} seats left)</span>
                        )}
                      </td>
                      <td className="px-2 text-muted-foreground">
                        {[reason, reason && s.source && `(${s.source})`].filter(Boolean).join(" ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </>
      )}
    </ShellView>
  );
}
