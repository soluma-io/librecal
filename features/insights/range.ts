import { addDays, formatDate, parseDate, wallToUtc } from "@/lib/availability/tz";

/** Pure date-range helpers for insights (INS-001). Dates are inclusive local dates in the viewer's zone. */

const MS_PER_DAY = 86_400_000;

export type InsightsRange = { start: number; end: number; tz: string };

export function dayCount(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / MS_PER_DAY) + 1;
}

/** The period of the same length that ends the day before `from`, for "compared with the previous period". */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const days = dayCount(from, to);
  const start = parseDate(from);
  return { from: formatDate(addDays(start, -days)), to: formatDate(addDays(start, -1)) };
}

export function bucketFor(days: number): "day" | "week" | "month" {
  if (days <= 31) return "day";
  return days <= 120 ? "week" : "month";
}

/** `[from 00:00, to+1 00:00)` in `tz` as epoch milliseconds. */
export function rangeOf(from: string, to: string, tz: string): InsightsRange {
  return {
    start: wallToUtc(parseDate(from), 0, tz, "later"),
    end: wallToUtc(addDays(parseDate(to), 1), 0, tz, "later"),
    tz,
  };
}
