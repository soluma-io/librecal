"use client";

import { CircleCheck, Clock, MapPin, Repeat, Users } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/cn";
import { type FormatPrefs, formatDateLong, formatDuration, formatTime } from "@/lib/format";
import { Markdown } from "@/lib/markdown";
import type { BookingFormConfig } from "./booking-form";

type Props = {
  title: string;
  hostName: string;
  description: string | null;
  durations: number[];
  duration: number;
  seated: boolean;
  hideDetails?: boolean;
  /** Stacked above the calendar (column layout) instead of beside it. */
  stacked: boolean;
  form: BookingFormConfig;
  prefs: FormatPrefs;
  /** False before hydration: only the static details render (no browser locale/zone yet). */
  ready: boolean;
  onDuration: (minutes: number) => void;
};

/** The event details column of the booking page (BKG-002). */
export function BookingDetails(props: Props) {
  const { form, prefs, duration, ready } = props;
  return (
    <aside
      className={cn(
        // Compact on phones: the calendar should start as high on the screen as possible.
        "flex flex-col gap-1.5 border-b border-border px-4 py-3 @lg/booker:gap-3 @lg/booker:p-6",
        !props.stacked && "@3xl/booker:border-b-0 @3xl/booker:border-r",
        props.hideDetails && "sr-only",
      )}
    >
      <p className="text-sm text-muted-foreground">{props.hostName}</p>
      <h1 data-type-exception className="text-xl font-semibold">
        {props.title}
      </h1>
      {ready && form.reschedule && (
        <Alert>
          <AlertDescription>
            Rescheduling your booking from {formatDateLong(form.reschedule.previousStart, prefs)},{" "}
            {formatTime(form.reschedule.previousStart, prefs)}.
          </AlertDescription>
        </Alert>
      )}
      {props.description && <Markdown source={props.description} className="text-sm text-muted-foreground" />}
      {ready && props.durations.length > 1 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Duration</legend>
          <div className="flex flex-wrap gap-2">
            {props.durations.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={d === duration}
                onClick={() => props.onDuration(d)}
                className={cn(
                  "h-7 rounded-md border px-2.5 text-sm font-medium",
                  d === duration
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-accent",
                )}
              >
                {formatDuration(d, prefs.locale)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {/* The meta lines run on one row on phones and stack beside the calendar. */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 @3xl/booker:flex-col @3xl/booker:gap-y-1.5">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Clock className="size-4" aria-hidden /> {formatDuration(duration, prefs.locale)}
        </p>
        {ready && form.recurring && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Repeat className="size-4" aria-hidden /> Can repeat{" "}
            {form.recurring.frequency === "weekly" ? "weekly" : "monthly"}, up to {form.recurring.maxCount} times
          </p>
        )}
        {ready && props.seated && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Users className="size-4" aria-hidden /> Group event
          </p>
        )}
        {ready &&
          form.locations.map((loc) => (
            <p key={loc.kind} className="flex items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="size-4" aria-hidden /> {loc.label}
            </p>
          ))}
        {ready && form.requiresConfirmation && !form.reschedule && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleCheck className="size-4" aria-hidden /> {props.hostName} confirms each request
          </p>
        )}
      </div>
      <div className="mt-auto hidden h-[3px] rounded-full bg-accent-gradient @3xl/booker:block" aria-hidden />
    </aside>
  );
}
