"use client";

import { format } from "date-fns";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseIsoDate, toIsoDate } from "@/lib/date-input";

/** Radix Select items need a non-empty value; this one means "all event types". */
const ALL_EVENT_TYPES = "__all";

type WeekDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type BookingFilterValues = { tab: string; eventType?: string; team?: string; from?: string; to?: string };

/** Radix Select needs a non-empty value; this one means "personal and team bookings". */
const ALL_BOOKINGS = "__all";
/** Matches PERSONAL_BOOKINGS in the bookings service. */
const PERSONAL = "personal";

/** `/bookings?tab=…&eventType=…&from=yyyy-MM-dd&to=yyyy-MM-dd`, the same GET params the page reads. */
function bookingsUrl(values: BookingFilterValues): string {
  const params = new URLSearchParams({ tab: values.tab });
  if (values.eventType) params.set("eventType", values.eventType);
  if (values.team) params.set("team", values.team);
  if (values.from) params.set("from", values.from);
  if (values.to) params.set("to", values.to);
  return `/bookings?${params}`;
}

/** Date range in a compact trigger label: "Sep 29 – Oct 12" (dates are local calendar days). */
function rangeLabel(from?: string, to?: string): string | null {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start && !end) return null;
  if (start && end)
    return from === to ? format(start, "MMM d, yyyy") : `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
  return start ? `From ${format(start, "MMM d, yyyy")}` : `Until ${format(end!, "MMM d, yyyy")}`;
}

/** A view row filter: a quiet button with its name and current value, opening the control in a popover. */
function FilterButton({ name, value, children, open, onOpenChange, align = "start" }: {
  name: string; value: string; children: ReactNode; open: boolean; onOpenChange: (open: boolean) => void; align?: "start" | "end";
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="bar" className="shrink-0 text-muted-foreground">
          {name}: <span className="text-foreground">{value}</span>
          <ChevronDown aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align={align}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Event type, team and date range filters for the host's bookings, as the view row's controls
 * (BKG-010). Every change navigates to the filtered URL, so the list itself stays a server-rendered page.
 */
export function BookingFilters({
  values,
  eventTypes,
  teams = [],
  weekStartsOn,
}: {
  values: BookingFilterValues;
  eventTypes: { id: string; title: string }[];
  /** The host's teams; with none, the team filter is left out. */
  teams?: { id: string; name: string }[];
  weekStartsOn?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<"eventType" | "team" | "date" | null>(null);
  const [draft, setDraft] = useState<DateRange | undefined>(undefined);
  const go = (next: Partial<BookingFilterValues>) =>
    startTransition(() => router.push(bookingsUrl({ ...values, ...next })));
  const label = rangeLabel(values.from, values.to);
  const filtered = Boolean(values.eventType || values.team || values.from || values.to);
  const eventTypeName = eventTypes.find((et) => et.id === values.eventType)?.title ?? "All";
  const teamName = values.team === PERSONAL ? "Personal only" : (teams.find((t) => t.id === values.team)?.name ?? "Personal and team");
  const toggle = (key: "eventType" | "team" | "date") => (next: boolean) => {
    if (next && key === "date") setDraft({ from: parseIsoDate(values.from), to: parseIsoDate(values.to ?? values.from) });
    setOpen(next ? key : null);
  };
  const apply = () => {
    setOpen(null);
    go({
      from: draft?.from ? toIsoDate(draft.from) : undefined,
      to: draft?.to ? toIsoDate(draft.to) : draft?.from ? toIsoDate(draft.from) : undefined,
    });
  };

  return (
    <div className="flex items-center gap-1" aria-busy={pending || undefined}>
      <FilterButton name="Event type" value={eventTypeName} open={open === "eventType"} onOpenChange={toggle("eventType")}>
        <Select
          value={values.eventType ?? ALL_EVENT_TYPES}
          onValueChange={(v) => {
            setOpen(null);
            go({ eventType: v === ALL_EVENT_TYPES ? undefined : v });
          }}
        >
          <SelectTrigger id="filter-event-type" aria-label="Event type" className="w-[220px] bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_EVENT_TYPES}>All event types</SelectItem>
            {eventTypes.map((et) => (
              <SelectItem key={et.id} value={et.id}>
                {et.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterButton>
      {teams.length > 0 && (
        <FilterButton name="Team" value={teamName} open={open === "team"} onOpenChange={toggle("team")}>
          <Select
            value={values.team ?? ALL_BOOKINGS}
            onValueChange={(v) => {
              setOpen(null);
              go({ team: v === ALL_BOOKINGS ? undefined : v });
            }}
          >
            <SelectTrigger id="filter-team" aria-label="Team" className="w-[200px] bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_BOOKINGS}>Personal and team</SelectItem>
              <SelectItem value={PERSONAL}>Personal only</SelectItem>
              {teams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterButton>
      )}
      <Popover open={open === "date"} onOpenChange={toggle("date")}>
        <PopoverTrigger asChild>
          <Button id="filter-dates" type="button" variant="ghost" size="bar" className="shrink-0 text-muted-foreground">
            Date: <span className="text-foreground">{label ?? "Any"}</span>
            <ChevronDown aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="range"
            selected={draft}
            onSelect={setDraft}
            defaultMonth={draft?.from}
            numberOfMonths={2}
            weekStartsOn={weekStartsOn as WeekDay | undefined}
            autoFocus
          />
          <div className="flex justify-end gap-2 border-t border-border p-2">
            <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>
              Reset
            </Button>
            <Button type="button" onClick={apply}>
              Apply
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {filtered && (
        <Button
          type="button"
          variant="link"
          size="bar"
          className="shrink-0 text-muted-foreground"
          onClick={() => go({ eventType: undefined, team: undefined, from: undefined, to: undefined })}
        >
          Clear
        </Button>
      )}
    </div>
  );
}
