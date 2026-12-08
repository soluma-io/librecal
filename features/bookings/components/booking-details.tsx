"use client";

import { Banknote, CircleCheck, Clock, MapPin, Repeat, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/cn";
import { type FormatPrefs, formatDateLong, formatDuration, formatTime } from "@/lib/format";
import { Markdown } from "@/lib/markdown";
import { formatMoney } from "@/lib/payments/money";
import type { BookingFormConfig } from "./booking-form";

type Props = {
  title: string;
  hostName: string;
  description: string | null;
  durations: number[];
  duration: number;
  seated: boolean;
  hideDetails?: boolean;
  /** In the event type editor's preview the title is not the page's h1. */
  preview?: boolean;
  /** Stacked above the calendar (column layout) instead of beside it. */
  stacked: boolean;
  form: BookingFormConfig;
  prefs: FormatPrefs;
  /** False before hydration: only the static details render (no browser locale/zone yet). */
  ready: boolean;
  /** The booker's zone and clock, shown in the header line of a narrow booker; null elsewhere. */
  zone?: ReactNode;
  onDuration: (minutes: number) => void;
};

/** The event details column of the booking page (BKG-002). */
export function BookingDetails(props: Props) {
  const { form, prefs, duration, ready } = props;
  const t = useTranslations("booking");
  const Title = props.preview ? "h2" : "h1";
  const meta: { key: string; icon: typeof Clock; label: string }[] = [
    { key: "length", icon: Clock, label: formatDuration(duration, prefs.locale) },
    ...(form.price ? [{ key: "price", icon: Banknote, label: formatMoney(form.price.amount, form.price.currency, prefs.locale) }] : []),
    ...(ready && form.recurring
      ? [{ key: "recurring", icon: Repeat, label: t(form.recurring.frequency === "weekly" ? "details.repeatsWeekly" : "details.repeatsMonthly", { count: form.recurring.maxCount }) }]
      : []),
    ...(ready && props.seated ? [{ key: "seated", icon: Users, label: t("details.group") }] : []),
    ...(ready ? form.locations.map((loc) => ({ key: `at-${loc.kind}`, icon: MapPin, label: loc.label })) : []),
    ...(ready && form.requiresConfirmation && !form.reschedule
      ? [{ key: "confirms", icon: CircleCheck, label: t("details.confirms", { host: props.hostName }) }]
      : []),
  ];
  return (
    <aside
      className={cn(
        // Compact on phones: the day strip should start as high on the screen as possible.
        "flex flex-col gap-2 border-b border-border px-4 pt-5 pb-3 @lg/booker:gap-3 @lg/booker:p-6",
        !props.stacked && "@3xl/booker:border-b-0 @3xl/booker:border-r",
        props.hideDetails && "sr-only",
      )}
    >
      <p className="text-sm text-muted-foreground">{props.hostName}</p>
      <Title data-type-exception className="text-xl font-semibold">
        {props.title}
      </Title>
      {ready && form.reschedule && (
        <Alert>
          <AlertDescription>
            {t("details.rescheduling", {
              date: formatDateLong(form.reschedule.previousStart, prefs),
              time: formatTime(form.reschedule.previousStart, prefs),
            })}
          </AlertDescription>
        </Alert>
      )}
      {props.description && <Markdown source={props.description} className="text-sm text-muted-foreground" />}
      {ready && props.durations.length > 1 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t("details.length")}</legend>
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
      {/* The meta lines run on one line on phones, as plain words with the zone at the end; beside the calendar they stack with icons. */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground @3xl/booker:flex-col @3xl/booker:items-start @3xl/booker:gap-y-1.5">
        {/* The dot ends a line's item, so a wrapped line never starts with one. */}
        {meta.map((item, i) => (
          <p key={item.key} className="flex items-center gap-2">
            <item.icon className="size-4 @max-3xl/booker:hidden" aria-hidden />
            <span>{item.label}</span>
            {(i < meta.length - 1 || props.zone) && (
              <span aria-hidden className={cn("-ml-1 @3xl/booker:hidden", i === meta.length - 1 && "@xl/booker:hidden")}>
                ·
              </span>
            )}
          </p>
        ))}
        {props.zone && <span className="flex min-w-0 items-center gap-1.5 @xl/booker:hidden">{props.zone}</span>}
      </div>
      <div className="mt-auto hidden h-[3px] rounded-full bg-accent-gradient @3xl/booker:block" aria-hidden />
    </aside>
  );
}
