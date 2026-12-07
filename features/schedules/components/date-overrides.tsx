"use client";

import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ConfigSection } from "@/components/config-page";
import { RowMenu } from "@/components/overflow-menu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";
import type { ScheduleForm } from "../schemas";
import { nextRange, overrideDay, type Range } from "../week";
import { RangeRow } from "./range-row";

type Override = ScheduleForm["overrides"][number];

function OverrideRow({
  override,
  editing,
  onEditingChange,
  onChange,
}: {
  override: Override;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onChange: (ranges: Range[] | null) => void;
}) {
  const t = useTranslations("availability.overrides");
  const { date, ranges } = override;
  const day = overrideDay(date, useLocale());
  const offId = `override-off-${date}`;
  const next = nextRange(ranges);
  return (
    <li className="border-b border-border">
      <div className="grid min-h-11 grid-cols-[160px_minmax(0,1fr)_28px] items-center py-1.5">
        <span className="text-sm font-medium">
          {t("dayTile", { month: day.month, day: day.day })}
          <span className="font-normal text-muted-foreground">{t("dayWeekday", { weekday: day.weekday })}</span>
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {ranges.length === 0
            ? t("unavailableAllDay")
            : ranges.map((r) => t("rangeText", { start: r.start, end: r.end })).join(", ")}
        </span>
        <RowMenu label={t("dayLabel", { day: day.day, month: day.monthLong })}>
          <DropdownMenuItem onSelect={() => onEditingChange(!editing)}>{editing ? t("done") : t("edit")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onChange(null)}>{t("delete")}</DropdownMenuItem>
        </RowMenu>
      </div>
      {editing && (
        <div className="flex flex-col gap-2 pb-3 pl-0">
          <div className="flex items-center gap-2">
            <Checkbox
              id={offId}
              checked={ranges.length === 0}
              onCheckedChange={(v) => onChange(v === true ? [] : [{ start: "09:00", end: "17:00" }])}
            />
            <Label htmlFor={offId} className="font-normal text-muted-foreground">
              {t("unavailableAllDay")}
            </Label>
          </div>
          {ranges.map((range, i) => (
            <RangeRow
              key={i}
              range={range}
              label={t("rangeName", { date, number: i + 1 })}
              onChange={(r) => onChange(ranges.map((x, j) => (j === i ? r : x)))}
              onRemove={() => onChange(ranges.filter((_, j) => j !== i))}
            />
          ))}
          {ranges.length > 0 && next && (
            <Button
              type="button"
              variant="ghost"
              size="bar"
              className="self-start"
              onClick={() => onChange([...ranges, next])}
            >
              <Plus aria-hidden />
              {t("addHours")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** The Date overrides section: one row per date (edited in place from its ⋮), then "+ Add an override". */
export function DateOverrides({
  overrides,
  weekStart,
  onOverrideChange,
}: {
  overrides: Override[];
  weekStart: number;
  onOverrideChange: (date: string, ranges: Range[] | null) => void;
}) {
  const t = useTranslations("availability.overrides");
  const [newDate, setNewDate] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const taken = overrides.some((o) => o.date === newDate);

  return (
    <ConfigSection id="date-overrides" title={t("title")} description={overrides.length === 0 ? t("empty") : undefined}>
      <div>
        {overrides.length > 0 && (
          <ul aria-labelledby="date-overrides" className="flex flex-col border-t border-border">
            {overrides.map((o) => (
              <OverrideRow
                key={o.date}
                override={o}
                editing={editing === o.date}
                onEditingChange={(on) => setEditing(on ? o.date : null)}
                onChange={(ranges) => {
                  onOverrideChange(o.date, ranges);
                  if (ranges === null) setEditing(null);
                }}
              />
            ))}
          </ul>
        )}
        <div className={cn("flex flex-wrap items-center gap-2", overrides.length > 0 && "pt-3")}>
          <DatePicker
            id="newOverride"
            aria-label={t("addLabel")}
            placeholder={t("addPlaceholder")}
            value={newDate}
            onValueChange={setNewDate}
            weekStartsOn={weekStart}
            className="w-auto [&>button]:h-8 [&>button]:rounded-md [&>button]:bg-muted [&>button]:px-2.5 max-medium:[&>button]:h-10 [&>button]:text-foreground [&>button]:data-[empty=true]:text-foreground [&>button>svg]:hidden"
          />
          {newDate && (
            <Button
              type="button"
              variant="outline"
              size="bar"
              disabled={taken}
              onClick={() => {
                onOverrideChange(newDate, [{ start: "09:00", end: "17:00" }]);
                setEditing(newDate);
                setNewDate("");
              }}
            >
              {t("addButton")}
            </Button>
          )}
          {taken && <p className="text-[13px] text-muted-foreground">{t("taken")}</p>}
        </div>
      </div>
    </ConfigSection>
  );
}
