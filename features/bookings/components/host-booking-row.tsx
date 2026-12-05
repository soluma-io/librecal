import Link from "next/link";
import type { ReactNode } from "react";
import { locationSummary, meetingJoinUrl } from "@/features/dashboard/overview";
import { type FormatPrefs, formatDateLong, formatTime } from "@/lib/format";
import { formatAnswer, sourceLabel } from "../host-list";
import type { HostBooking } from "../server/service";

/** The details grid's row: a muted label beside its value, 96 px / 1fr. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3">
      {/* The hidden colon keeps "Company: ACME" readable as one phrase for screen readers. */}
      <dt className="text-muted-foreground">
        {label}
        <span className="sr-only">{": "}</span>
      </dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** How a rejected or cancelled booking ended, or null. */
export function statusLine(b: HostBooking): string | null {
  if (b.status === "rejected") return `Rejected${b.rejectionReason ? `: ${b.rejectionReason}` : ""}`;
  if (b.status === "cancelled")
    return `${b.rescheduled ? "Rescheduled" : `Cancelled by ${b.cancelledBy ?? "system"}`}${b.cancellationReason ? `: ${b.cancellationReason}` : ""}`;
  return null;
}

const STATUS_LABELS: Record<string, string> = { pending: "Needs confirmation", accepted: "Confirmed" };

/** The booking sheet's body: when, who, where, the answers and the notes. */
export function HostBookingDetails({ b, prefs }: { b: HostBooking; prefs: FormatPrefs }) {
  const startAt = b.startAt.getTime();
  const endAt = b.endAt.getTime();
  const primary = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const others = b.attendees.filter((a) => !a.isGuest && a !== primary);
  const guests = b.attendees.filter((a) => a.isGuest);
  const minutes = Math.round((endAt - startAt) / 60_000);
  const locationUrl = meetingJoinUrl(b.locationValue);
  const ended = statusLine(b);
  const source = sourceLabel(b.source, b.utm);
  const answers = Object.entries(b.responses);

  return (
    <div className="flex flex-col gap-4 text-sm">
      <dl className="flex flex-col gap-2.5">
        <Detail label="When">
          <span className="tabular-nums">
            {formatDateLong(startAt, prefs)}, {formatTime(startAt, prefs)} to {formatTime(endAt, prefs)} ({minutes} min)
          </span>
        </Detail>
        <Detail label="Event type">{b.eventTitle}</Detail>
        {primary && (
          <Detail label="Attendee">
            {primary.name} ({primary.email})
          </Detail>
        )}
        {others.length > 0 && <Detail label="Attendees">{others.map((a) => `${a.name} (${a.email})`).join(", ")}</Detail>}
        {guests.length > 0 && <Detail label="Guests">{guests.map((g) => g.email).join(", ")}</Detail>}
        <Detail label="Where">
          {locationUrl ? (
            <a href={locationUrl} target="_blank" rel="noreferrer" className="break-all text-foreground underline underline-offset-4">
              {b.locationValue}
            </a>
          ) : (
            (b.locationValue ?? locationSummary(b.locationKind, b.locationValue).label)
          )}
        </Detail>
        {source && <Detail label="Source">{source}</Detail>}
        <Detail label="Status">{STATUS_LABELS[b.status] ?? b.status[0].toUpperCase() + b.status.slice(1)}</Detail>
      </dl>
      {ended && <p className="text-destructive">{ended}</p>}
      {answers.length > 0 && (
        <section aria-label="Answers" className="flex flex-col">
          <h3 className="flex h-8 items-center text-xs font-medium text-muted-foreground">Answers</h3>
          <dl className="flex flex-col gap-2.5">
            {answers.map(([key, value]) => (
              <Detail key={key} label={b.questionLabels[key] ?? key}>
                {formatAnswer(value)}
              </Detail>
            ))}
          </dl>
        </section>
      )}
      {b.notes && (
        <section className="flex flex-col">
          <h3 className="flex h-8 items-center text-xs font-medium text-muted-foreground">Notes</h3>
          <p className="rounded-lg bg-muted px-3 py-2.5 leading-relaxed">“{b.notes}”</p>
        </section>
      )}
      {b.syncFailed && (
        <p className="text-destructive">
          Calendar sync failed for this booking.{" "}
          <Link href="/settings/calendars" className="underline underline-offset-4">
            Check your calendars
          </Link>
          .
        </p>
      )}
    </div>
  );
}
