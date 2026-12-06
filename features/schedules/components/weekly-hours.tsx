"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/cn";
import { copyDay as copyDayRules, dayOrder, nextRange, type Range, type Rule, weekdayName } from "../week";
import { RangeRow } from "./range-row";

/** "Copy Monday's hours to": pick the days that get Monday's hours. */
function CopyDayDialog({
  weekday,
  weekStart,
  open,
  onOpenChange,
  onCopy,
}: {
  weekday: number;
  weekStart: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: (targets: number[]) => void;
}) {
  const t = useTranslations("availability.weekly");
  const locale = useLocale();
  const [targets, setTargets] = useState<number[]>([]);
  const name = weekdayName(weekday, locale);
  const others = dayOrder(weekStart).filter((d) => d !== weekday);
  const toggle = (day: number, on: boolean) => setTargets((t) => (on ? [...t, day] : t.filter((d) => d !== day)));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) setTargets([]);
      }}
    >
      <DialogContent className="max-w-xs">
        <DialogHeader>
          <DialogTitle>{t("copyTitle", { day: name })}</DialogTitle>
          <DialogDescription className="sr-only">{t("copyDescription", { day: name })}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1">
          {others.map((day) => (
            <li key={day} className="flex min-h-8 items-center gap-2.5">
              <Checkbox
                id={`copy-${weekday}-${day}`}
                checked={targets.includes(day)}
                onCheckedChange={(v) => toggle(day, v === true)}
              />
              <Label htmlFor={`copy-${weekday}-${day}`} className="flex-1 font-normal">
                {weekdayName(day, locale)}
              </Label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setTargets(others)}>
            {t("selectAll")}
          </Button>
          <Button
            type="button"
            disabled={targets.length === 0}
            onClick={() => {
              onCopy(targets);
              onOpenChange(false);
            }}
          >
            {t("apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A range as a chip ("09:00 to 13:00"); a click opens its two times and a remove. */
function RangeChip({
  range,
  label,
  onChange,
  onRemove,
}: {
  range: Range;
  label: string;
  onChange: (r: Range) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("availability.weekly");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={t("rangeButton", { start: range.start, end: range.end, label })}
          className="h-7 rounded-md bg-background px-2 font-normal tabular-nums"
        >
          {t("rangeText", { start: range.start, end: range.end })}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <RangeRow range={range} label={label} onChange={onChange} onRemove={onRemove} />
      </PopoverContent>
    </Popover>
  );
}

function DayRow(props: {
  weekday: number;
  weekStart: number;
  ranges: Range[];
  onChange: (ranges: Range[]) => void;
  onCopy: (targets: number[]) => void;
}) {
  const { weekday, ranges, onChange } = props;
  const t = useTranslations("availability.weekly");
  const name = weekdayName(weekday, useLocale());
  const on = ranges.length > 0;
  const next = nextRange(ranges);
  const [copying, setCopying] = useState(false);

  return (
    <div className="grid min-h-11 grid-cols-[44px_110px_minmax(0,1fr)_28px] items-center border-b border-border py-1.5">
      <Switch
        checked={on}
        aria-label={t("available", { day: name })}
        onCheckedChange={(v) => onChange(v ? [{ start: "09:00", end: "17:00" }] : [])}
      />
      <span className={cn("text-sm font-medium", !on && "text-muted-foreground")}>{name}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {on ? (
          ranges.map((range, i) => (
            <RangeChip
              key={i}
              range={range}
              label={t("rangeName", { day: name, number: i + 1 })}
              onChange={(r) => onChange(ranges.map((x, j) => (j === i ? r : x)))}
              onRemove={() => onChange(ranges.filter((_, j) => j !== i))}
            />
          ))
        ) : (
          <span className="text-sm text-muted-foreground">{t("unavailable")}</span>
        )}
      </div>
      <RowMenu label={name}>
        <DropdownMenuItem onSelect={() => setCopying(true)}>{t("copyToOther")}</DropdownMenuItem>
        <DropdownMenuItem disabled={!next} onSelect={() => next && onChange([...ranges, next])}>
          {t("addRange")}
        </DropdownMenuItem>
      </RowMenu>
      <CopyDayDialog
        weekday={weekday}
        weekStart={props.weekStart}
        open={copying}
        onOpenChange={setCopying}
        onCopy={props.onCopy}
      />
    </div>
  );
}

/** The seven day rows under the "Weekly hours" label. */
export function WeeklyHours({
  rules,
  weekStart,
  onRulesChange,
}: {
  rules: Rule[];
  weekStart: number;
  onRulesChange: (update: (rules: Rule[]) => Rule[]) => void;
}) {
  const setDay = (weekday: number, ranges: Range[]) =>
    onRulesChange((all) =>
      [...all.filter((r) => r.weekday !== weekday), ...ranges.map((r) => ({ ...r, weekday }))].toSorted(
        (a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start),
      ),
    );
  return (
    <div>
      {dayOrder(weekStart).map((weekday) => (
        <DayRow
          key={weekday}
          weekday={weekday}
          weekStart={weekStart}
          ranges={rules.filter((r) => r.weekday === weekday).map(({ start, end }) => ({ start, end }))}
          onChange={(ranges) => setDay(weekday, ranges)}
          onCopy={(targets) => onRulesChange((all) => copyDayRules(all, weekday, targets))}
        />
      ))}
    </div>
  );
}
