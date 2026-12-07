"use client";

import { ChevronLeft, Funnel, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";
import type { DateRange } from "react-day-picker";
import { VIEW_CHIPS_ACTION_CLASS, type ViewChip, ViewChips } from "@/components/shell/view-row";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseIsoDate, toIsoDate } from "@/lib/date-input";

/** Radix Select items need a non-empty value; this one means "all event types". */
const ALL_EVENT_TYPES = "__all";

type WeekDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type BookingFilterValues = { tab: string; eventType?: string; team?: string; from?: string; to?: string };

export type BookingFilterProps = {
  values: BookingFilterValues;
  eventTypes: { id: string; title: string }[];
  /** The person's teams (every team for an admin); with none, the team filter is left out. `allHosts`: choosing it lists every host's bookings. */
  teams?: { id: string; name: string; allHosts?: boolean }[];
  weekStartsOn?: number;
};

/** Radix Select needs a non-empty value; this one means "personal and team bookings". */
const ALL_BOOKINGS = "__all";
/** Matches PERSONAL_BOOKINGS in the bookings service. */
const PERSONAL = "personal";

/** `/bookings?tab=…&eventType=…&team=…&from=yyyy-MM-dd&to=yyyy-MM-dd`, the same GET params the page reads. */
export function bookingsUrl(values: BookingFilterValues): string {
  const params = new URLSearchParams({ tab: values.tab });
  if (values.eventType) params.set("eventType", values.eventType);
  if (values.team) params.set("team", values.team);
  if (values.from) params.set("from", values.from);
  if (values.to) params.set("to", values.to);
  return `/bookings?${params}`;
}

/**
 * The filters with another team: an event type belongs to the list of the view it was picked in (a team the
 * person runs offers that team's types), so changing the team drops it.
 */
export function withTeam(values: BookingFilterValues, team: string | undefined): BookingFilterValues {
  return team === values.team ? values : { ...values, team, eventType: undefined };
}

/** How many filters are set: event type, team and the date range count one each. */
export function appliedCount(values: BookingFilterValues): number {
  return Number(Boolean(values.eventType)) + Number(Boolean(values.team)) + Number(Boolean(values.from || values.to));
}

type Translate = ReturnType<typeof useTranslations<"bookings.filters">>;

/** Date range as a short label: "Sep 29 – Oct 12, 2026" (dates are local calendar days). */
function rangeLabel(t: Translate, locale: string, from?: string, to?: string): string | null {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start && !end) return null;
  const short = (d: Date) => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(d);
  const full = (d: Date) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" }).format(d);
  if (start && end)
    return from === to ? t("singleDay", { date: full(start) }) : t("range", { start: short(start), end: full(end) });
  return start ? t("from", { date: full(start) }) : t("until", { date: full(end!) });
}

/**
 * The popover's body: the three filters, one under the other. Event type and team apply as soon as one is picked;
 * Date opens a calendar in the same popover, applied with Apply.
 */
export function BookingFilterFields({
  values,
  eventTypes,
  teams = [],
  weekStartsOn,
  go,
}: BookingFilterProps & {
  /** Navigates to the filtered list and closes the popover. */
  go: (next: Partial<BookingFilterValues>) => void;
}) {
  const t = useTranslations("bookings.filters");
  const locale = useLocale();
  const [draft, setDraft] = useState<DateRange | undefined>(undefined);
  const [picking, setPicking] = useState(false);

  if (picking) {
    return (
      <div className="flex flex-col">
        <div className="flex h-8 items-center gap-1 px-1">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("back")} onClick={() => setPicking(false)}>
            <ChevronLeft aria-hidden />
          </Button>
          <span className="font-medium">{t("date")}</span>
        </div>
        <Calendar
          mode="range"
          selected={draft}
          onSelect={setDraft}
          defaultMonth={draft?.from}
          weekStartsOn={weekStartsOn as WeekDay | undefined}
          autoFocus
        />
        <div className="flex justify-end gap-2 border-t border-border p-2">
          <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>
            {t("reset")}
          </Button>
          <Button
            type="button"
            onClick={() =>
              go({
                from: draft?.from ? toIsoDate(draft.from) : undefined,
                to: draft?.to ? toIsoDate(draft.to) : draft?.from ? toIsoDate(draft.from) : undefined,
              })
            }
          >
            {t("apply")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-1">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="filter-event-type" className="text-xs font-medium text-muted-foreground">
          {t("eventType")}
        </label>
        <Select
          value={values.eventType ?? ALL_EVENT_TYPES}
          onValueChange={(v) => go({ eventType: v === ALL_EVENT_TYPES ? undefined : v })}
        >
          <SelectTrigger id="filter-event-type" className="w-full bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_EVENT_TYPES}>{t("allEventTypes")}</SelectItem>
            {eventTypes.map((et) => (
              <SelectItem key={et.id} value={et.id}>
                {et.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {teams.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter-team" className="text-xs font-medium text-muted-foreground">
            {t("team")}
          </label>
          <Select
            value={values.team ?? ALL_BOOKINGS}
            onValueChange={(v) => go(withTeam(values, v === ALL_BOOKINGS ? undefined : v))}
          >
            <SelectTrigger id="filter-team" className="w-full bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_BOOKINGS}>{t("personalAndTeam")}</SelectItem>
              <SelectItem value={PERSONAL}>{t("personalOnly")}</SelectItem>
              {teams.map((team) => (
                <SelectItem key={team.id} value={team.id}>
                  {team.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span id="filter-dates-label" className="text-xs font-medium text-muted-foreground">
          {t("date")}
        </span>
        <Button
          id="filter-dates"
          type="button"
          variant="outline"
          aria-labelledby="filter-dates-label filter-dates"
          className="w-full justify-start bg-card font-normal"
          onClick={() => {
            setDraft({ from: parseIsoDate(values.from), to: parseIsoDate(values.to ?? values.from) });
            setPicking(true);
          }}
        >
          {rangeLabel(t, locale, values.from, values.to) ?? t("any")}
        </Button>
      </div>
    </div>
  );
}

/** A popover holding the filters, opened by `trigger`. Every change navigates, so the list stays a server page. */
function FilterPopover({
  trigger,
  align,
  ...props
}: BookingFilterProps & { trigger: ReactNode; align: "start" | "end" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const go = (next: Partial<BookingFilterValues>) => {
    setOpen(false);
    startTransition(() => router.push(bookingsUrl({ ...props.values, ...next }), { scroll: false }));
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild aria-busy={pending || undefined}>
        {trigger}
      </PopoverTrigger>
      <PopoverContent align={align} className="w-auto min-w-64 p-1.5">
        {/* The content unmounts on close, so each opening starts at the three filters. */}
        <BookingFilterFields {...props} go={go} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The view row's Filter: a ghost button with its icon, its word (icon only on a phone) and the number of filters
 * set. It opens the event type, team and date filters; those in use show as chips under the row.
 */
export function BookingFilterButton(props: BookingFilterProps) {
  const t = useTranslations("bookings.filters");
  const count = appliedCount(props.values);
  return (
    <FilterPopover
      {...props}
      align="end"
      trigger={
        <Button
          type="button"
          variant="ghost"
          size="bar"
          aria-label={count > 0 ? t("filterApplied", { count }) : t("filter")}
          className="px-2 font-normal text-muted-foreground max-medium:px-1.5"
        >
          <Funnel className="size-4" strokeWidth={1.75} aria-hidden />
          <span className="max-medium:sr-only">{t("filter")}</span>
          {count > 0 && <span className="text-xs text-foreground tabular-nums">{count}</span>}
        </Button>
      }
    />
  );
}

/**
 * The filters in use, as chips under the view row: each "Name: value" with an X that clears it, then "+ Add filter"
 * (the same popover as Filter) and Reset. Nothing is drawn while no filter is set.
 */
export function BookingFilterChips(props: BookingFilterProps) {
  const t = useTranslations("bookings.filters");
  const locale = useLocale();
  const { values, eventTypes, teams = [] } = props;
  const chips: ViewChip[] = [];
  if (values.eventType) {
    chips.push({
      id: "eventType",
      name: t("eventType"),
      value: eventTypes.find((et) => et.id === values.eventType)?.title ?? t("unknown"),
      clearHref: bookingsUrl({ ...values, eventType: undefined }),
    });
  }
  if (values.team) {
    const chosen = teams.find((x) => x.id === values.team);
    chips.push({
      id: "team",
      name: t("team"),
      value:
        values.team === PERSONAL
          ? t("personalOnly")
          : chosen
            ? chosen.allHosts
              ? t("teamAllHosts", { team: chosen.name })
              : chosen.name
            : t("unknown"),
      clearHref: bookingsUrl(withTeam(values, undefined)),
    });
  }
  const range = rangeLabel(t, locale, values.from, values.to);
  if (range) {
    chips.push({
      id: "date",
      name: t("date"),
      value: range,
      clearHref: bookingsUrl({ ...values, from: undefined, to: undefined }),
    });
  }
  return (
    <ViewChips
      chips={chips}
      resetHref={bookingsUrl({ tab: values.tab })}
      add={
        <FilterPopover
          {...props}
          align="start"
          trigger={
            <button type="button" className={VIEW_CHIPS_ACTION_CLASS}>
              <Plus className="size-3.5" aria-hidden />
              {t("addFilter")}
            </button>
          }
        />
      }
    />
  );
}
