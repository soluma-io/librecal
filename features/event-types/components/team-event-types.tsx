import Link from "next/link";
import { RowMenu } from "@/components/overflow-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/cn";
import type { EventTypeStatus } from "../list-view";
import type { MyTeamEventType } from "../server/list";

const KIND: Record<MyTeamEventType["schedulingType"], string> = {
  collective: "collective",
  round_robin: "round robin",
  managed: "managed",
};

/** A team's event type as a row of the one table: the owner column names the team and how it schedules. */
export function TeamEventTypeRow({
  item,
  status,
  className,
  cellsClassName,
}: {
  item: MyTeamEventType;
  status: EventTypeStatus;
  className: string;
  /** The list's class for the cells after the title. */
  cellsClassName: string;
}) {
  const href = item.canEdit ? `/teams/${item.teamId}/event-types/${item.id}` : `/teams/${item.teamId}`;
  const off = status === "off";
  return (
    <li className={className}>
      <div className="flex min-w-0 flex-col gap-0.5 @max-[60rem]:col-start-1 @max-[60rem]:row-start-1">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Link
            href={href}
            className={cn("truncate text-sm font-medium hover:underline", off && "text-muted-foreground")}
          >
            {item.title}
          </Link>
          {off && <Badge variant="chip">Off</Badge>}
        </span>
        <span className="truncate text-xs text-muted-foreground">{item.teamName}</span>
      </div>
      {/* The team list query carries no location and no weekly count, so Where and This week stay empty. */}
      <div className={cellsClassName}>
        <span className="tabular-nums">{item.durationMinutes} min</span>
        <span className="@max-[60rem]:hidden" />
        <span className="truncate">
          {item.teamName}, {KIND[item.schedulingType]}
        </span>
        <span className="@max-[60rem]:hidden" />
      </div>
      <span className="text-xs text-muted-foreground @max-[60rem]:col-start-2 @max-[60rem]:row-start-1">
        {off ? "Off" : "On"}
      </span>
      <div className="@max-[60rem]:col-start-3 @max-[60rem]:row-start-1">
        <RowMenu label={item.title}>
          <DropdownMenuItem asChild>
            <Link href={href}>{item.canEdit ? "Edit" : "Open team"}</Link>
          </DropdownMenuItem>
        </RowMenu>
      </div>
    </li>
  );
}

/** "Owner: …" in the view row: me, or one of my teams (the choice lives in `?owner=`). */
export function OwnerFilter({
  current,
  options,
}: {
  current: string | null;
  options: { value: string | null; label: string; href: string }[];
}) {
  const selected = options.find((o) => o.value === current) ?? options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="bar" className="shrink-0 font-normal text-muted-foreground">
          Owner: {selected.label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        {options.map((o) => (
          <DropdownMenuItem key={o.label} asChild>
            <Link href={o.href} scroll={false}>
              {o.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
