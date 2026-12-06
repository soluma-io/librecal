/** Pure display helpers for the Settings page (no server or browser APIs). */

/** Up to two initials for the avatar: "Erin Example" → "EE", "cher" → "C". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return `${first}${last}`.toUpperCase();
}

/** A zone's UTC offset and its current wall time, in the page's language: { offset: "GMT+3", time: "21:30" }. */
export function zoneClock(timeZone: string, now: Date, hour12: boolean, locale: string): { offset: string; time: string } | null {
  try {
    const offset =
      new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "shortOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";
    const time = new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: hour12 ? "numeric" : "2-digit",
      minute: "2-digit",
      hourCycle: hour12 ? "h12" : "h23",
    }).format(now);
    return { offset, time };
  } catch {
    return null; // an unknown zone shows nothing rather than breaking the form
  }
}

/** The name of a week-start day (0 Sunday, 1 Monday, 6 Saturday) in the page's language. */
export function weekdayName(day: number, locale: string): string {
  // 7 January 2024 was a Sunday; the date is formatted in UTC so no zone shifts the day.
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(Date.UTC(2024, 0, 7 + day));
}
