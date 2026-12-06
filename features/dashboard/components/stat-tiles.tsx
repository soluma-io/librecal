import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { StatTile } from "@/components/stat-tile";
import type { DashboardData } from "../server/overview";
import { bookedMinutes, type OverviewBooking, weekDelta } from "../overview";

/** Text is 13 px throughout the app, so the tile's number keeps its weight but not the primitive's 20 px size. */
const Num = ({ n }: { n: number }) => <span className="text-sm">{n}</span>;

/** The four numbers across the top: two columns below 1100 px, four from there. */
export function StatTiles({ today, data }: { today: OverviewBooking[]; data: DashboardData }) {
  const t = useTranslations("shell.home");
  const locale = useLocale();
  const minutes = today.reduce((sum, b) => sum + Math.round((b.endAt - b.startAt) / 60_000), 0);
  const delta = weekDelta(data.week.count, data.week.previous);
  return (
    <section aria-label={t("stats.label")} className="grid grid-cols-2 gap-3 wide:grid-cols-4">
      <StatTile label={t("stats.today")} value={<Num n={today.length} />}>
        {t("stats.meetingsBooked", { count: today.length, duration: bookedMinutes(minutes, locale) })}
      </StatTile>
      <StatTile label={t("stats.thisWeek")} value={<Num n={data.week.count} />}>
        {t(delta.message.key, delta.message.values)}
      </StatTile>
      <StatTile label={t("stats.needsConfirmation")} value={<Num n={data.pendingCount} />}>
        {data.pendingCount > 0 ? (
          <Link href="/bookings?tab=unconfirmed" className="text-foreground underline underline-offset-4">
            {t("stats.reviewRequests")}
          </Link>
        ) : (
          t("stats.allCaughtUp")
        )}
      </StatTile>
      <StatTile label={t("stats.noShows")} value={<Num n={data.noShows.count} />}>
        {data.noShows.of > 0 ? t("stats.ofMeetings", { count: data.noShows.of }) : t("stats.noPastMeetings")}
      </StatTile>
    </section>
  );
}
