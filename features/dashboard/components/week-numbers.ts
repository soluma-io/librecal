import type { DashboardData } from "../server/overview";

/** A message of `shell.home.week` with its arguments; the page translates it. */
export type WeekPart = { key: "bookings" | "more" | "fewer" | "same" | "noShows"; values?: { count: number } };

/**
 * This week's numbers as the parts of Home's one muted line: "12 bookings this week · 4 more than
 * last week · 2 no-shows in the last 30 days". No-shows only once there are past meetings to count;
 * nothing at all for an account with no bookings either week and no past meetings.
 */
export function weekNumbers(week: DashboardData["week"], noShows: DashboardData["noShows"]): WeekPart[] {
  if (week.count === 0 && week.previous === 0 && noShows.of === 0) return [];
  const diff = week.count - week.previous;
  const parts: WeekPart[] = [
    { key: "bookings", values: { count: week.count } },
    diff > 0 ? { key: "more", values: { count: diff } } : diff < 0 ? { key: "fewer", values: { count: -diff } } : { key: "same" },
  ];
  if (noShows.of > 0) parts.push({ key: "noShows", values: { count: noShows.count } });
  return parts;
}
