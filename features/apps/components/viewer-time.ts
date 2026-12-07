import "server-only";
import { getLocale } from "next-intl/server";
import type { Database } from "@/db/client";
import { getProfile } from "@/features/settings/server/service";
import type { FormatPrefs } from "@/lib/format";

/** The viewer's language, time zone and clock, for times written on the server. */
export async function viewerPrefs(db: Database, userId: string): Promise<FormatPrefs> {
  const [profile, locale] = await Promise.all([getProfile(db, userId), getLocale()]);
  return { locale, timeZone: profile?.timeZone ?? "UTC", hour12: profile?.timeFormat === 12 };
}

/** "7 Dec 2026, 14:05" in the viewer's language and zone. */
export function dateTimeIn(prefs: FormatPrefs): (at: Date) => string {
  const format = new Intl.DateTimeFormat(prefs.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: prefs.timeZone,
    hour12: prefs.hour12,
  });
  return (at) => format.format(at);
}

/** "7 Dec 2026" in the viewer's language and zone. */
export function dateIn(prefs: FormatPrefs): (at: Date) => string {
  const format = new Intl.DateTimeFormat(prefs.locale, { dateStyle: "medium", timeZone: prefs.timeZone });
  return (at) => format.format(at);
}
