import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { CancelBookingForm, LocalTime } from "@/features/bookings/components/manage-booking";
import { mapLink } from "@/features/bookings/location";
import { bookingPagePath } from "@/features/bookings/server/booking-path";
import { attendeeMayCancel, remainingOccurrences } from "@/features/bookings/server/decisions";
import { findBookingForManage } from "@/features/bookings/server/service";
import { googleCalendarUrl, outlookCalendarUrl } from "@/lib/calendar-links";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";

// The URL carries the manage token: never send it as a referrer, never index it.
export const metadata: Metadata = { title: "Your booking", robots: { index: false }, referrer: "no-referrer" };

/**
 * Confirmation and self-service page (BKG-007/008/009). With a valid manage token the booker
 * sees attendee details and can cancel or reschedule; without it only the basics are shown.
 */
export default async function BookingPage({ params, searchParams }: PageProps<"/booking/[uid]">) {
  const { uid } = await params;
  const { token, new: isNew } = await searchParams;
  const tokenValue = typeof token === "string" ? token : null;
  const found = await findBookingForManage(getDb(), uid, tokenValue);
  if (!found) notFound();
  const { booking: b, host, eventType, seat } = found;
  // Seat holders (EVT-012) see their own booking details; other seats only if the host allows.
  const canManage = found.canManage || seat !== null;
  const attendees = seat && !eventType.seatsShowAttendees ? [seat] : found.attendees;

  const now = requestTime();
  const start = b.startAt.getTime();
  const end = b.endAt.getTime();
  const cancelled = b.status === "cancelled" || b.status === "rejected";
  const pending = b.status === "pending";
  const upcoming = !cancelled && end > now;
  const selfCancel = attendeeMayCancel(eventType, start, now);
  const selfReschedule = found.canManage && !eventType.disableRescheduling && !b.recurringSeriesId && selfCancel;
  const series = found.canManage && b.recurringSeriesId ? await remainingOccurrences(getDb(), b.recurringSeriesId, now) : [];
  // Where to book this event type again: /team/{team}/{slug} for team event types, not the
  // organizer's own page (that one 404s for them). Only looked up when a link is shown.
  const bookingPath = selfReschedule || cancelled ? await bookingPagePath(getDb(), b.eventTypeId, b.organizerId) : null;
  const location = canManage ? b.locationValue : null;
  const icsUrl = `/api/bookings/${encodeURIComponent(uid)}/ics${tokenValue ? `?token=${encodeURIComponent(tokenValue)}` : ""}`;
  // Without the manage token nobody learns who booked: show the event type, not the booking title.
  const title = canManage ? b.title : `${eventType.title} with ${host.name}`;
  const calendarEvent = { title, start, end, details: (seat ? seat.notes : found.canManage ? b.notes : null) ?? undefined, location: location ?? undefined };

  return (
    <main className="flex flex-1 flex-col items-center bg-muted medium:px-4 medium:py-12">
      <div className="flex w-full max-w-[560px] flex-col gap-4 rounded-xl border border-border bg-card p-6 max-medium:flex-1 max-medium:rounded-none max-medium:border-x-0">
        <Badge variant={cancelled ? "attention" : pending ? "warning" : "chip"} className="self-start">
          {cancelled ? "Cancelled" : pending ? `Waiting for ${host.name} to confirm` : "Confirmed"}
        </Badge>
        <h1 data-type-exception className="text-xl font-semibold">
          {b.status === "rejected"
            ? "This booking request was declined"
            : cancelled
              ? b.rescheduled
                ? "This booking was rescheduled"
                : "This booking is cancelled"
              : pending
                ? "Waiting for the host to confirm"
                : isNew
                  ? "You are scheduled"
                  : "Your booking"}
        </h1>
        {isNew && !cancelled && !pending && <p className="text-muted-foreground">A calendar invitation is on its way to your email.</p>}
        {pending && <p className="text-muted-foreground">{host.name} needs to accept this request. You’ll get an email with the calendar invitation once they do.</p>}
        {series.length > 1 && <p className="text-muted-foreground">Part of a recurring booking: {series.length} upcoming occurrences.</p>}
        <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-2 border-y border-border py-4">
          <dt className="text-muted-foreground">What</dt>
          <dd className="font-medium">{title}</dd>
          <dt className="text-muted-foreground">When</dt>
          <dd className={cancelled ? "line-through" : ""}>
            <LocalTime start={start} end={end} />
          </dd>
          <dt className="text-muted-foreground">{found.hosts.length > 1 ? "Hosts" : "Host"}</dt>
          <dd>{found.hosts.map((h) => h.name).join(", ")}</dd>
          {canManage && (
            <>
              <dt className="text-muted-foreground">Invitees</dt>
              <dd>
                <ul>
                  {attendees.map((a) => (
                    <li key={a.id}>
                      {a.isGuest ? a.email : `${a.name} (${a.email})`}
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
          {canManage && b.locationKind && (
            <>
              <dt className="text-muted-foreground">Where</dt>
              <dd className="break-all">
                <LocationDetails kind={b.locationKind} value={location} />
              </dd>
            </>
          )}
          {canManage && (b.cancellationReason || b.rejectionReason) && cancelled && (
            <>
              <dt className="text-muted-foreground">Reason</dt>
              <dd>{b.rejectionReason ?? b.cancellationReason}</dd>
            </>
          )}
        </dl>

        {upcoming && !pending && (
          <div className="flex flex-col gap-2">
            <p className="font-semibold">Add to calendar</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <a href={googleCalendarUrl(calendarEvent)} target="_blank" rel="noopener noreferrer">
                  Google
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={outlookCalendarUrl(calendarEvent)} target="_blank" rel="noopener noreferrer">
                  Outlook
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={icsUrl} download="invite.ics">
                  Apple / .ics
                </a>
              </Button>
            </div>
          </div>
        )}

        {canManage && upcoming && tokenValue && (selfCancel ? (
          <div className="flex flex-wrap items-start gap-2">
            {selfReschedule && bookingPath && (
              <Button asChild>
                <Link href={`${bookingPath}?reschedule=${encodeURIComponent(uid)}&token=${encodeURIComponent(tokenValue)}`}>Reschedule</Link>
              </Button>
            )}
            <CancelBookingForm uid={uid} token={tokenValue} label={seat ? "Cancel my seat" : pending ? "Withdraw request" : "Cancel booking"} series={series.length > 1} />
          </div>
        ) : (
          <p className="text-muted-foreground">This booking can’t be changed online anymore. Please contact {host.name} directly.</p>
        ))}
        {cancelled && bookingPath && (
          <Alert>
            <AlertDescription>
              Need a new time?{" "}
              <Link className="text-foreground underline underline-offset-4" href={bookingPath}>
                Book again
              </Link>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </main>
  );
}

const VIDEO_NAMES: Record<string, string> = { google_meet: "Google Meet", ms_teams: "Microsoft Teams", zoom: "Zoom", jitsi: "Jitsi Meet", link: "Meeting link", meeting_server: "Video call" };

const videoName = (kind: string) => (kind === "meeting_server" ? (getEnv().meetingServer?.name ?? VIDEO_NAMES[kind]) : VIDEO_NAMES[kind]);

/** Location details for participants (INT-010/011). */
function LocationDetails({ kind, value }: { kind: string; value: string | null }) {
  const link = (url: string, label?: string) => (
    <a href={url} className="text-foreground underline underline-offset-4" rel="noopener noreferrer" target="_blank">
      {label ?? url}
    </a>
  );
  if (kind in VIDEO_NAMES) {
    if (value && /^https?:\/\//.test(value)) return <>{videoName(kind)}: {link(value)}</>;
    return <>{videoName(kind)} (the link will be in your confirmation email)</>;
  }
  if (kind === "in_person" && value) return <>{value} · {link(mapLink(value), "Open map")}</>;
  if ((kind === "phone_host" || kind === "phone") && value) return <>Call {link(`tel:${value}`, value)}</>;
  if (kind === "phone_attendee" && value) return <>The host will call you at {value}</>;
  return <>{value}</>;
}
