import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import type { BadgeTone, EventTypeListRow, EventTypeStatus } from "../list-view";
import type { MyTeamEventType } from "../server/list";
import { EventTypeRowMenu, EventTypeSwitch } from "./event-type-row-actions";
import { TeamEventTypeRow } from "./team-event-types";

/** The one table: name and link, length, where, owner, this week, on, ⋮. Stacked on two lines below 600 px. */
export const ROW_GRID =
  "grid items-center gap-x-3 px-2 grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[minmax(0,1fr)_120px_160px_150px_90px_60px_28px]";

const BADGE_VARIANT: Record<BadgeTone, "warning" | "chip"> = { warning: "warning", outline: "chip", muted: "chip" };

/** A list row: one of the host's own event types, or one from a team the host belongs to. */
type RowKey = { status: EventTypeStatus; title: string; slug: string };
export type ListRow = RowKey &
  (
    | { kind: "mine"; row: EventTypeListRow; first: boolean; last: boolean }
    | { kind: "team"; item: MyTeamEventType }
  );

function MineRow({ row, first, last, canEmbed }: { row: EventTypeListRow; first: boolean; last: boolean; canEmbed: boolean }) {
  const off = row.status === "off";
  return (
    <li className={cn(ROW_GRID, "min-h-14 gap-y-1 border-b border-border py-2 medium:gap-y-0 medium:py-0")}>
      <div className="flex min-w-0 flex-col gap-0.5 max-medium:col-start-1 max-medium:row-start-1">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Link
            href={`/event-types/${row.id}`}
            className={cn("truncate text-sm font-medium hover:underline", off && "text-muted-foreground")}
          >
            {row.title}
          </Link>
          {row.badges.map((b) => (
            <Badge key={b.label} variant={BADGE_VARIANT[b.tone]}>
              {b.label}
            </Badge>
          ))}
        </span>
        <span className="truncate text-xs text-muted-foreground">/{row.slug}</span>
      </div>
      <div className="col-span-3 row-start-2 flex min-w-0 flex-wrap gap-x-3 text-xs text-muted-foreground medium:contents">
        <span className="tabular-nums">{row.durations}</span>
        <span className="truncate">{row.location}</span>
        <span className="truncate">You</span>
        <span className="tabular-nums medium:text-right">
          {row.week.value} {row.week.label}
        </span>
      </div>
      <div className="max-medium:col-start-2 max-medium:row-start-1">
        <EventTypeSwitch id={row.id} title={row.title} enabled={!off} />
      </div>
      <div className="max-medium:col-start-3 max-medium:row-start-1">
        <EventTypeRowMenu id={row.id} title={row.title} url={row.url} canEmbed={canEmbed} first={first} last={last} />
      </div>
    </li>
  );
}

/** The host's event types and their teams' in one bare table (the view row filters it). */
export function EventTypeList({ rows, canEmbed }: { rows: ListRow[]; canEmbed: boolean }) {
  return (
    <section aria-label="Your event types">
      <div
        aria-hidden
        className={cn(ROW_GRID, "hidden h-8 border-b border-border text-xs font-medium text-muted-foreground medium:grid")}
      >
        <span>Name</span>
        <span>Length</span>
        <span>Where</span>
        <span>Owner</span>
        <span className="text-right">This week</span>
        <span>On</span>
        <span />
      </div>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No event types match.</p>
      ) : (
        <ul>
          {rows.map((r) =>
            r.kind === "mine" ? (
              <MineRow key={r.row.id} row={r.row} first={r.first} last={r.last} canEmbed={canEmbed} />
            ) : (
              <TeamEventTypeRow key={r.item.id} item={r.item} status={r.status} className={cn(ROW_GRID, "min-h-14 gap-y-1 border-b border-border py-2 medium:gap-y-0 medium:py-0")} />
            ),
          )}
        </ul>
      )}
    </section>
  );
}
