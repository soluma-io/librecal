import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { TopBarMenu } from "@/components/overflow-menu";
import { ShellView } from "@/components/shell/shell-view";
import { ViewRow } from "@/components/shell/view-row";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { getDb } from "@/db/client";
import { BookingFilters } from "@/features/bookings/components/booking-filters";
import { BookingListRow } from "@/features/bookings/components/booking-list-row";
import { BookingSheet } from "@/features/bookings/components/booking-sheet";
import { type BookingDay, groupByDay } from "@/features/bookings/host-list";
import {
  BOOKING_TABS,
  type BookingTab,
  type HostBooking,
  listHostBookings,
} from "@/features/bookings/server/service";
import { listEventTypes } from "@/features/event-types/server/service";
import { listMyTeams } from "@/features/teams/server/service";
import { addDays, localDateOf, parseDate, wallToUtc } from "@/lib/availability/tz";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { type FormatPrefs, formatDateLong, formatWeekdayDate, timeZoneLabel } from "@/lib/format";
import { hrefWith, pickSheetRow, SHEET_NONE } from "@/lib/shell/sheet";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shell.nav");
  return { title: t("bookings") };
}

const NOTICES = ["cancelled", "accepted", "rejected"] as const;
const isNotice = (value: unknown): value is (typeof NOTICES)[number] => NOTICES.some((n) => n === value);

/** Radix Select items need a non-empty value; this one submits "all event types". */
const ALL_EVENT_TYPES = "__all";

/** A `yyyy-MM-dd` query value, or undefined when missing or malformed. */
function isoParam(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  try {
    parseDate(value);
    return value;
  } catch {
    return undefined;
  }
}

const dayStart = (value: string | undefined, tz: string, endOfDay = false) =>
  value === undefined ? undefined : wallToUtc(endOfDay ? addDays(parseDate(value), 1) : parseDate(value), 0, tz);

function dayLabel(t: Awaited<ReturnType<typeof getTranslations<"bookings.page">>>, group: BookingDay<HostBooking>, prefs: FormatPrefs, now: number): string {
  const noon = wallToUtc(group.date, 12 * 60, prefs.timeZone);
  const sameYear = group.date.year === localDateOf(now, prefs.timeZone).year;
  const date = sameYear ? formatWeekdayDate(noon, prefs) : formatDateLong(noon, prefs);
  return group.relative ? t(group.relative, { date }) : date;
}

/** Host bookings dashboard (BKG-010). */
export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  const user = await requireUser();
  const params = await searchParams;
  const tab: BookingTab = BOOKING_TABS.includes(params.tab as BookingTab) ? (params.tab as BookingTab) : "upcoming";
  const tz = user.timeZone ?? "UTC";
  const [t, tabs, locale] = await Promise.all([getTranslations("bookings.page"), getTranslations("bookings.tabs"), getLocale()]);
  const prefs = { locale, timeZone: tz, hour12: user.timeFormat === 12 };
  const db = getDb();
  const now = requestTime();
  const eventTypeId =
    typeof params.eventType === "string" && params.eventType && params.eventType !== ALL_EVENT_TYPES
      ? params.eventType
      : undefined;
  // Narrows the host's own bookings; an id of a team they're not in simply matches nothing.
  const teamFilter = typeof params.team === "string" && params.team && params.team.length <= 64 ? params.team : undefined;
  const from = isoParam(params.from);
  const to = isoParam(params.to);
  const filter = { eventTypeId, team: teamFilter, from: dayStart(from, tz), to: dayStart(to, tz, true), now };
  const [bookings, eventTypes, teams] = await Promise.all([
    listHostBookings(db, user.id, { ...filter, tab }),
    listEventTypes(db, user.id),
    listMyTeams(db, user.id),
  ]);
  const current = Object.fromEntries(
    Object.entries(params).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[0] !== "notice" && entry[0] !== "booking",
    ),
  );
  const href = (changes: Record<string, string | null>) => hrefWith("/bookings", current, changes);
  const groups = groupByDay(bookings, (b) => b.startAt.getTime(), now, tz);
  const selected = typeof params.booking === "string" ? params.booking : undefined;
  const { row: open, explicit } = pickSheetRow(bookings, selected);

  return (
    <ShellView
      sheet={
        open && (
          <BookingSheet
            key={open.uid}
            b={open}
            tab={tab}
            prefs={prefs}
            now={now}
            closeHref={href({ booking: SHEET_NONE })}
            defaultOpen={!explicit}
          />
        )
      }
    >
      <PageHeader
        icon="bookings"
        title={tabs(tab)}
        actions={
          <TopBarMenu>
            <DropdownMenuItem asChild>
              <Link href="/availability/troubleshoot">{t("troubleshooter")}</Link>
            </DropdownMenuItem>
          </TopBarMenu>
        }
      />
      <ViewRow end={t("timesIn", { zone: timeZoneLabel(tz, now, locale) })}>
        <BookingFilters
          key={`${eventTypeId ?? ""}|${teamFilter ?? ""}|${from ?? ""}|${to ?? ""}`}
          values={{ tab, eventType: eventTypeId, team: teamFilter, from, to }}
          eventTypes={eventTypes.map((et) => ({ id: et.id, title: et.title }))}
          teams={teams.map((t) => ({ id: t.id, name: t.name }))}
          weekStartsOn={user.weekStart ?? undefined}
        />
      </ViewRow>
      {isNotice(params.notice) && (
        <Alert variant="success">
          <AlertDescription>{t(`notices.${params.notice}`)}</AlertDescription>
        </Alert>
      )}
      {bookings.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{t(`empty.${tab}`)}</p>
      ) : (
        groups.map((group) => {
          const label = dayLabel(t, group, prefs, now);
          return (
            <section key={label} aria-label={label}>
              <h2 className="flex h-8 items-center text-xs font-medium text-muted-foreground">{label}</h2>
              <ul>
                {group.rows.map((b) => (
                  <BookingListRow
                    key={b.id}
                    b={b}
                    prefs={prefs}
                    now={now}
                    selected={open?.uid === b.uid}
                    href={href({ booking: b.uid })}
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </ShellView>
  );
}
