"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { minutesText } from "@/features/dashboard/overview";
import { toggleTeamEventTypeAction } from "@/features/teams/server/actions";
import { cn } from "@/lib/cn";
import { type EventTypeStatus, teamAccess } from "../list-view";
import type { MyTeamEventType } from "../server/list";

const KIND = {
  collective: "teamCollective",
  round_robin: "teamRoundRobin",
  managed: "teamManaged",
} as const satisfies Record<MyTeamEventType["schedulingType"], string>;

/**
 * The on switch of a team's event type, for those who run the team. It flips at once; the list then
 * reloads so the status tabs count it in its new place, and a refused change flips back.
 */
function TeamEventTypeSwitch({ item }: { item: MyTeamEventType }) {
  const t = useTranslations("eventTypes.rowActions");
  const router = useRouter();
  const [on, setOn] = useState(item.enabled);
  const [pending, startTransition] = useTransition();
  return (
    <span className="flex h-7 items-center">
      <Switch
        checked={on}
        disabled={pending}
        aria-label={t("switchLabel", { title: item.title })}
        onCheckedChange={(checked) => {
          setOn(checked);
          startTransition(async () => {
            const state = await toggleTeamEventTypeAction(item.teamId, item.id, checked);
            if (state.status === "error") setOn(!checked);
            router.refresh();
          });
        }}
      />
    </span>
  );
}

/**
 * A team's event type as a row of the one table: the owner column names the team and how it schedules.
 * Admins and the team's managers get the switch and ⋮ Edit, and the title opens the team's editor. A
 * team member who only hosts it sees the row read only: plain title, its state as a word, no ⋮.
 */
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
  const t = useTranslations("eventTypes.list");
  const locale = useLocale();
  const manage = teamAccess(item) === "manage";
  const href = `/teams/${item.teamId}/event-types/${item.id}`;
  const off = status === "off";
  const titleClass = cn("truncate text-sm font-medium", off && "text-muted-foreground");
  return (
    <li className={className}>
      <div className="flex min-w-0 flex-col gap-0.5 @max-[60rem]:col-start-1 @max-[60rem]:row-start-1">
        {manage ? (
          <Link href={href} className={cn(titleClass, "hover:underline")}>
            {item.title}
          </Link>
        ) : (
          <span className={titleClass}>{item.title}</span>
        )}
        <span className="truncate text-xs text-muted-foreground">{manage ? item.teamName : t("teamYouHost")}</span>
      </div>
      {/* The team list query carries no location and no weekly count, so Where and This week stay empty. */}
      <div className={cellsClassName}>
        <span className="tabular-nums">{minutesText(item.durationMinutes, locale)}</span>
        <span className="@max-[60rem]:hidden" />
        <span className="truncate">
          {t("teamOwner", { team: item.teamName, kind: t(KIND[item.schedulingType]) })}
        </span>
        <span className="@max-[60rem]:hidden" />
      </div>
      <div className="@max-[60rem]:col-start-2 @max-[60rem]:row-start-1">
        {manage ? (
          <TeamEventTypeSwitch key={String(item.enabled)} item={item} />
        ) : (
          <span className="text-xs text-muted-foreground">{off ? t("teamOff") : t("teamOn")}</span>
        )}
      </div>
      <div className="@max-[60rem]:col-start-3 @max-[60rem]:row-start-1">
        {manage && (
          <RowMenu label={item.title}>
            <DropdownMenuItem asChild>
              <Link href={href}>
                <Pencil aria-hidden />
                {t("teamEdit")}
              </Link>
            </DropdownMenuItem>
          </RowMenu>
        )}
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
  const t = useTranslations("eventTypes.list");
  const selected = options.find((o) => o.value === current) ?? options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="bar" className="shrink-0 font-normal text-muted-foreground">
          {t("ownerFilter", { label: selected.label })}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        {options.map((o) => (
          <DropdownMenuItem key={o.value ?? ""} asChild>
            <Link href={o.href} scroll={false}>
              {o.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
