import Link from "next/link";
import { StatTile } from "@/components/stat-tile";
import type { DashboardData } from "../server/overview";
import { bookedMinutes, type OverviewBooking, weekDelta } from "../overview";

const meetings = (n: number) => `${n} meeting${n === 1 ? "" : "s"}`;

/** Text is 13 px throughout the app, so the tile's number keeps its weight but not the primitive's 20 px size. */
const Num = ({ n }: { n: number }) => <span className="text-sm">{n}</span>;

/** The four numbers across the top: two columns below 1100 px, four from there. */
export function StatTiles({ today, data }: { today: OverviewBooking[]; data: DashboardData }) {
  const minutes = today.reduce((sum, b) => sum + Math.round((b.endAt - b.startAt) / 60_000), 0);
  const delta = weekDelta(data.week.count, data.week.previous);
  return (
    <section aria-label="At a glance" className="grid grid-cols-2 gap-3 wide:grid-cols-4">
      <StatTile label="Today" value={<Num n={today.length} />}>
        {meetings(today.length)} · {bookedMinutes(minutes)} booked
      </StatTile>
      <StatTile label="This week" value={<Num n={data.week.count} />}>
        {delta.text}
      </StatTile>
      <StatTile label="Needs confirmation" value={<Num n={data.pendingCount} />}>
        {data.pendingCount > 0 ? (
          <Link href="/bookings?tab=unconfirmed" className="text-foreground underline underline-offset-4">
            Review requests
          </Link>
        ) : (
          "All caught up"
        )}
      </StatTile>
      <StatTile label="No-shows · 30 days" value={<Num n={data.noShows.count} />}>
        {data.noShows.of > 0 ? `of ${meetings(data.noShows.of)}` : "No past meetings yet"}
      </StatTile>
    </section>
  );
}
