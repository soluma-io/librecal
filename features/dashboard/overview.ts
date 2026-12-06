/**
 * Pure helpers behind the dashboard home (ADM-005): grouping, wording and summaries. All time
 * math goes through the host's IANA time zone; nothing here reads the clock or the database.
 */
import { addDays, compareDates, type LocalDate, localDateOf, localParts, parseDate, wallToUtc, weekdayOf } from "@/lib/availability/tz";
import { LOCATION_LABELS, type LocationKind } from "@/features/event-types/schemas";
import { formatDuration } from "@/lib/format";

const MINUTE = 60_000;

/** A message of `shell.home` with its arguments: pure code names the words, the page translates them. */
export type HomeMessage = {
  key:
    | "greeting.morning" | "greeting.afternoon" | "greeting.evening"
    | "summary.none" | "summary.live" | "summary.done" | "summary.next"
    | "startsIn" | "startsNow" | "delta.more" | "delta.fewer" | "delta.same" | "stepsLeft"
    | "hoursVary" | "noWorkingDays"
    | "location.videoCall" | "location.phoneCall" | "location.phoneCallValue" | "location.inPerson"
    | "location.inPersonValue" | "location.meetingLink" | "location.noLocation";
  values?: Record<string, string | number>;
};

export type OverviewBooking = {
  id: string;
  uid: string;
  status: "accepted" | "pending";
  startAt: number;
  endAt: number;
  eventTitle: string;
  /** Team event types (collective, round robin): the team, shown as a badge. Null for personal ones. */
  teamName: string | null;
  attendeeName: string | null;
  locationKind: LocationKind | "phone" | null;
  locationValue: string | null;
};

export function greeting(now: number, timeZone: string): HomeMessage {
  const { hour } = localParts(now, timeZone);
  if (hour >= 5 && hour < 12) return { key: "greeting.morning" };
  if (hour >= 12 && hour < 18) return { key: "greeting.afternoon" };
  return { key: "greeting.evening" };
}

/** "1 h 35 min" in English (the app's own short form); every other language goes through Intl. */
function hoursAndMinutes(minutes: number, locale: string): string {
  if (locale !== "en") return formatDuration(minutes, locale);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h} h ${m} min`;
  return h ? `${h} h` : `${m} min`;
}

/** "In 25 min", "In 1 h 35 min", or "Now" once it has started. */
export function relativeStart(startAt: number, now: number, locale = "en"): HomeMessage {
  if (startAt <= now) return { key: "startsNow" };
  return { key: "startsIn", values: { duration: hoursAndMinutes(Math.max(1, Math.round((startAt - now) / MINUTE)), locale) } };
}

/** A length in minutes only, short: "90 min" (Intl, so "90 Min." in German). */
export const minutesText = (minutes: number, locale = "en"): string =>
  new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" }).format(minutes);

/** Total booked time: "2 h 15 min". */
export const bookedMinutes = (minutes: number, locale = "en"): string => hoursAndMinutes(minutes, locale);

export type DayGroup = { day: "today" | "tomorrow"; date: LocalDate; bookings: OverviewBooking[] };

/** Today's and tomorrow's bookings (host time zone), empty days left out. */
export function dayGroups(bookings: readonly OverviewBooking[], now: number, timeZone: string): DayGroup[] {
  const today = localDateOf(now, timeZone);
  const days: DayGroup[] = [
    { day: "today", date: today, bookings: [] },
    { day: "tomorrow", date: addDays(today, 1), bookings: [] },
  ];
  return days
    .map((group) => ({
      ...group,
      bookings: bookings.filter((b) => compareDates(localDateOf(b.startAt, timeZone), group.date) === 0),
    }))
    .filter((group) => group.bookings.length > 0);
}

/** A wait in words ("25 minutes", "2 hours"), from Intl. */
const waitText = (minutes: number, locale: string): string =>
  minutes < 60
    ? new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "long" }).format(minutes)
    : new Intl.NumberFormat(locale, { style: "unit", unit: "hour", unitDisplay: "long" }).format(Math.round(minutes / 60));

/** The sentence under the greeting, e.g. "You have 3 meetings today. The next one starts in 25 minutes." */
export function todaySummary(today: readonly OverviewBooking[], now: number, locale = "en"): HomeMessage {
  const count = today.length;
  if (count === 0) return { key: "summary.none" };
  if (today.some((b) => b.startAt <= now && b.endAt > now)) return { key: "summary.live", values: { count } };
  const next = today.find((b) => b.startAt > now);
  if (!next) return { key: "summary.done", values: { count } };
  const minutes = Math.max(1, Math.round((next.startAt - now) / MINUTE));
  return { key: "summary.next", values: { count, wait: waitText(minutes, locale) } };
}

/** This week (from the host's first weekday, local midnight) and where last week started. */
export function weekWindow(now: number, timeZone: string, weekStart: number): { start: number; end: number; previousStart: number } {
  const today = localDateOf(now, timeZone);
  const first = addDays(today, -((weekdayOf(today) - weekStart + 7) % 7));
  return {
    start: wallToUtc(first, 0, timeZone),
    end: wallToUtc(addDays(first, 7), 0, timeZone),
    previousStart: wallToUtc(addDays(first, -7), 0, timeZone),
  };
}

export function weekDelta(thisWeek: number, lastWeek: number): { message: HomeMessage; tone: "up" | "down" | "flat" } {
  const diff = thisWeek - lastWeek;
  if (diff > 0) return { message: { key: "delta.more", values: { count: diff } }, tone: "up" };
  if (diff < 0) return { message: { key: "delta.fewer", values: { count: -diff } }, tone: "down" };
  return { message: { key: "delta.same" }, tone: "flat" };
}

export type LocationIcon = "video" | "phone" | "pin";

/** The same summary as `locationSummary`, as a message for the page's translator (`label` is set for brand names). */
export function locationMessage(kind: OverviewBooking["locationKind"], value: string | null): { icon: LocationIcon; message: HomeMessage | { label: string } } {
  switch (kind) {
    case "phone":
    case "phone_host":
    case "phone_attendee":
      return { icon: "phone", message: value ? { key: "location.phoneCallValue", values: { value } } : { key: "location.phoneCall" } };
    case "in_person":
      return { icon: "pin", message: value ? { key: "location.inPersonValue", values: { value } } : { key: "location.inPerson" } };
    case "link":
      return { icon: "video", message: { key: "location.meetingLink" } };
    case null:
      return { icon: "video", message: { key: "location.noLocation" } };
    case "meeting_server":
      return { icon: "video", message: { key: "location.videoCall" } };
    default:
      return { icon: "video", message: { label: LOCATION_LABELS[kind] } };
  }
}

/** ceiling: English only; the dashboard uses `locationMessage`. The bookings list still calls this until its task moves to the message form. */
export function locationSummary(kind: OverviewBooking["locationKind"], value: string | null): { icon: LocationIcon; label: string } {
  switch (kind) {
    case "phone":
    case "phone_host":
    case "phone_attendee":
      return { icon: "phone", label: value ? `Phone call · ${value}` : "Phone call" };
    case "in_person":
      return { icon: "pin", label: value ? `In person · ${value}` : "In person" };
    case "link":
      return { icon: "video", label: "Meeting link" };
    case null:
      return { icon: "video", label: "No location" };
    default:
      return { icon: "video", label: LOCATION_LABELS[kind] };
  }
}

/** A location value the host can open to join, or null (phone numbers, addresses, unsafe schemes). */
export function meetingJoinUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

type Rule = { weekday: number; start: string; end: string };

/** A weekday's name from Intl (0 is Sunday; 2024-01-07 was one). */
const weekdayName = (weekday: number, locale: string, width: "long" | "short"): string =>
  new Intl.DateTimeFormat(locale, { weekday: width, timeZone: "UTC" }).format(Date.UTC(2024, 0, 7 + weekday));

export function weekdayChips(rules: readonly Rule[], weekStart: number, locale = "en"): { weekday: number; letter: string; name: string; on: boolean }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const weekday = (weekStart + i) % 7;
    const name = weekdayName(weekday, locale, "long");
    return { weekday, letter: name[0], name, on: rules.some((r) => r.weekday === weekday) };
  });
}

/** "09:00 – 17:00" when every working day has that one range. */
export function hoursSummary(rules: readonly Rule[], varies = "Hours vary by day"): string | null {
  if (rules.length === 0) return null;
  const days = new Set(rules.map((r) => r.weekday));
  const ranges = new Set(rules.map((r) => `${r.start} – ${r.end}`));
  return days.size === rules.length && ranges.size === 1 ? [...ranges][0] : varies;
}

export function nextOverride(
  overrides: readonly { date: string; ranges: readonly unknown[] }[],
  today: LocalDate,
): { date: LocalDate; unavailable: boolean } | null {
  const upcoming = overrides
    .map((o) => ({ date: parseDate(o.date), unavailable: o.ranges.length === 0 }))
    .filter((o) => compareDates(o.date, today) >= 0)
    .toSorted((a, b) => compareDates(a.date, b.date));
  return upcoming[0] ?? null;
}

/** "Mon – Fri" for a run of working days (in week order), else "Mon, Wed, Fri". */
export function workingDaysLabel(rules: readonly Rule[], weekStart: number, locale = "en", none = "No working days"): string {
  const on = weekdayChips(rules, weekStart, locale).filter((d) => d.on);
  if (on.length === 0) return none;
  const short = (d: { weekday: number }) => weekdayName(d.weekday, locale, "short");
  const first = on[0];
  const last = on[on.length - 1];
  const position = (weekday: number) => (weekday - weekStart + 7) % 7;
  const isRun = on.length > 2 && position(last.weekday) - position(first.weekday) === on.length - 1;
  return isRun ? `${short(first)} – ${short(last)}` : on.map(short).join(", ");
}

export function stepsLeft(left: number): HomeMessage {
  return { key: "stepsLeft", values: { count: left } };
}
