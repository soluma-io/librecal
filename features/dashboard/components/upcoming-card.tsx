import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { TeamBadge } from "@/features/teams/components/team-badge";
import { wallToUtc } from "@/lib/availability/tz";
import { type FormatPrefs, formatShortDate, formatTime } from "@/lib/format";
import { type DayGroup, locationSummary, type OverviewBooking, relativeStart } from "../overview";

const DAY_WORD = { today: "Today", tomorrow: "Tomorrow" } as const;

/** One booking: time, title over who, chips. The row is a link that opens the booking's sheet. */
function BookingRow({ b, prefs, nextId, now }: { b: OverviewBooking; prefs: FormatPrefs; nextId: string | null; now: number }) {
  const who = b.attendeeName ?? "an invitee";
  const minutes = Math.round((b.endAt - b.startAt) / 60_000);
  return (
    <li>
      <Link
        href={`/bookings?booking=${b.uid}`}
        className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-b border-border p-2 hover:bg-accent/60 medium:grid-cols-[120px_minmax(0,1fr)_auto]"
      >
        <span className="tabular-nums">
          {formatTime(b.startAt, prefs)} to {formatTime(b.endAt, prefs)}
        </span>
        <span className="order-3 col-span-2 flex min-w-0 flex-col medium:order-none medium:col-span-1">
          <span className="truncate font-medium">{`${b.eventTitle} with ${who}`}</span>
          <span className="truncate text-xs text-muted-foreground">
            {locationSummary(b.locationKind, b.locationValue).label} · {minutes} min
          </span>
        </span>
        <span className="flex flex-wrap justify-self-end gap-1">
          {b.status === "pending" && <Badge variant="warning">Needs confirmation</Badge>}
          {b.id === nextId && b.status === "accepted" && <Badge variant="chip">{relativeStart(b.startAt, now)}</Badge>}
          {b.teamName && <TeamBadge name={b.teamName} />}
        </span>
      </Link>
    </li>
  );
}

/** Today's and tomorrow's bookings, grouped by day. */
export function UpcomingCard({ groups, prefs, now }: { groups: DayGroup[]; prefs: FormatPrefs; now: number }) {
  const today = groups.find((g) => g.day === "today");
  const nextId = today?.bookings.find((b) => b.status === "accepted" && b.endAt > now)?.id ?? null;
  return (
    <section aria-label="Upcoming" className="flex flex-col">
      {groups.map((group) => (
        <div key={group.day}>
          <h2 className="flex h-8 items-center text-xs font-medium text-muted-foreground">
            {DAY_WORD[group.day]}, {formatShortDate(wallToUtc(group.date, 12 * 60, prefs.timeZone), prefs)}
          </h2>
          <ul className="border-t border-border">
            {group.bookings.map((b) => (
              <BookingRow key={b.id} b={b} prefs={prefs} nextId={nextId} now={now} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
