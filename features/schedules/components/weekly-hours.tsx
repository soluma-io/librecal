"use client";

import { Copy, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/cn";
import { copyDay as copyDayRules, dayOrder, nextRange, type Range, type Rule, weekdayName } from "../week";
import { ICON_BUTTON_CLASS, RangeRow } from "./range-row";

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
        <ul data-pick-list className="flex flex-col gap-1">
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

/**
 * One weekday: its switch and name, then each range as "09:00 – 17:00 ×" with add (+) and copy
 * after the first; an unavailable day says so in muted text. The ranges wrap under the name when
 * the row is too narrow for both (a phone), an unavailable day stays on one line.
 */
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
  const switchId = `day-${weekday}`;

  return (
    <li data-testid="day-row" className="flex flex-wrap items-start gap-x-4 gap-y-1.5 border-b border-border py-2">
      <div className="flex h-8 w-36 shrink-0 items-center gap-3 max-medium:h-10">
        <Switch
          id={switchId}
          checked={on}
          aria-label={t("available", { day: name })}
          onCheckedChange={(v) => onChange(v ? [{ start: "09:00", end: "17:00" }] : [])}
        />
        <label htmlFor={switchId} className={cn("truncate text-sm font-medium", !on && "text-muted-foreground")}>
          {name}
        </label>
      </div>
      {on ? (
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1.5">
          {ranges.map((range, i) => (
            <RangeRow
              key={i}
              range={range}
              label={t("rangeName", { day: name, number: i + 1 })}
              onChange={(r) => onChange(ranges.map((x, j) => (j === i ? r : x)))}
              onRemove={() => onChange(ranges.filter((_, j) => j !== i))}
            >
              {i === 0 && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-bar"
                    disabled={!next}
                    aria-label={t("addRange", { day: name })}
                    title={t("addRange", { day: name })}
                    onClick={() => next && onChange([...ranges, next])}
                    className={ICON_BUTTON_CLASS}
                  >
                    <Plus aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-bar"
                    aria-label={t("copy", { day: name })}
                    title={t("copy", { day: name })}
                    onClick={() => setCopying(true)}
                    className={ICON_BUTTON_CLASS}
                  >
                    <Copy aria-hidden />
                  </Button>
                </>
              )}
            </RangeRow>
          ))}
        </div>
      ) : (
        <span className="flex h-8 items-center text-[13px] text-muted-foreground max-medium:h-10">
          {t("unavailable")}
        </span>
      )}
      <CopyDayDialog
        weekday={weekday}
        weekStart={props.weekStart}
        open={copying}
        onOpenChange={setCopying}
        onCopy={props.onCopy}
      />
    </li>
  );
}

/** The seven day rows of the Weekly hours section, split by hairlines. */
export function WeeklyHours({
  rules,
  weekStart,
  onRulesChange,
  labelledBy,
}: {
  rules: Rule[];
  weekStart: number;
  onRulesChange: (update: (rules: Rule[]) => Rule[]) => void;
  /** The section heading's id. */
  labelledBy?: string;
}) {
  const setDay = (weekday: number, ranges: Range[]) =>
    onRulesChange((all) =>
      [...all.filter((r) => r.weekday !== weekday), ...ranges.map((r) => ({ ...r, weekday }))].toSorted(
        (a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start),
      ),
    );
  return (
    <ul aria-labelledby={labelledBy} className="flex flex-col border-t border-border">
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
    </ul>
  );
}
