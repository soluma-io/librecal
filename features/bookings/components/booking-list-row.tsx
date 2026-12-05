import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { locationSummary } from "@/features/dashboard/overview";
import { TeamBadge } from "@/features/teams/components/team-badge";
import { cn } from "@/lib/cn";
import { type FormatPrefs, formatTime } from "@/lib/format";
import { guestsLabel } from "../host-list";
import type { HostBooking } from "../server/service";

function Chips({ b, now }: { b: HostBooking; now: number }) {
  const guests = b.attendees.filter((a) => a.isGuest).length;
  const decidable = b.status === "pending" && b.endAt.getTime() > now;
  return (
    <>
      {b.status === "pending" && <Badge variant={decidable ? "warning" : "chip"}>{decidable ? "Needs confirmation" : "Never confirmed"}</Badge>}
      {b.rescheduleRequestedAt && (b.status === "accepted" || b.status === "pending") && <Badge variant="chip">New time requested</Badge>}
      {b.recurringSeriesId && <Badge variant="chip">Recurring</Badge>}
      {guests > 0 && <Badge variant="chip">{guestsLabel(guests)}</Badge>}
      {b.syncFailed && <Badge variant="attention">Calendar sync failed</Badge>}
      {b.teamName && <TeamBadge name={b.teamName} />}
    </>
  );
}

/** One booking in the list: time, who, where and its chips. The row is a link that opens the booking's sheet. */
export function BookingListRow({ b, href, selected, prefs, now }: { b: HostBooking; href: string; selected: boolean; prefs: FormatPrefs; now: number }) {
  const primary = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const name = primary?.name ?? "Invitee";
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "grid min-h-12 w-full items-center gap-x-3 gap-y-0.5 border-b border-border p-2 text-left hover:bg-accent/60",
          "grid-cols-[minmax(0,1fr)_auto] medium:grid-cols-[120px_minmax(0,1fr)_180px_200px]",
          selected && "bg-accent",
        )}
      >
        <span className="tabular-nums">
          {formatTime(b.startAt.getTime(), prefs)} to {formatTime(b.endAt.getTime(), prefs)}
        </span>
        <span className="order-3 col-span-2 flex min-w-0 flex-col gap-0.5 medium:order-none medium:col-span-1">
          <span className="truncate font-medium">{`${b.eventTitle} with ${name}`}</span>
          <span className="truncate text-xs text-muted-foreground">{primary?.email}</span>
        </span>
        <span className="hidden truncate text-muted-foreground medium:block">{locationSummary(b.locationKind, b.locationValue).label}</span>
        <span className="flex flex-wrap justify-self-start gap-1">
          <Chips b={b} now={now} />
        </span>
      </Link>
    </li>
  );
}
