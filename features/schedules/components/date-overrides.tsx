"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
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
  const { date, ranges } = override;
  const day = overrideDay(date);
  const offId = `override-off-${date}`;
  const next = nextRange(ranges);
  return (
    <li className="border-b border-border">
      <div className="grid min-h-11 grid-cols-[160px_minmax(0,1fr)_28px] items-center py-1.5">
        <span className="text-sm font-medium">
          {day.month} {day.day}
          <span className="font-normal text-muted-foreground">, {day.weekday}</span>
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {ranges.length === 0 ? "Unavailable all day" : ranges.map((r) => `${r.start} to ${r.end}`).join(", ")}
        </span>
        <RowMenu label={day.label}>
          <DropdownMenuItem onSelect={() => onEditingChange(!editing)}>{editing ? "Done" : "Edit"}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onChange(null)}>Delete</DropdownMenuItem>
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
              Unavailable all day
            </Label>
          </div>
          {ranges.map((range, i) => (
            <RangeRow
              key={i}
              range={range}
              label={`${date} range ${i + 1}`}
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
              Add hours
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** Date overrides: the label, one row per date (edited in place from its ⋮), then "+ Add an override". */
export function DateOverrides({
  overrides,
  weekStart,
  onOverrideChange,
}: {
  overrides: Override[];
  weekStart: number;
  onOverrideChange: (date: string, ranges: Range[] | null) => void;
}) {
  const [newDate, setNewDate] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const taken = overrides.some((o) => o.date === newDate);

  return (
    <section aria-labelledby="date-overrides">
      <h2 id="date-overrides" className="flex h-8 items-center text-xs font-medium text-muted-foreground">
        Date overrides
      </h2>
      {overrides.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">
          Change your hours for specific dates, or mark a date as unavailable.
        </p>
      ) : (
        <ul className="flex flex-col">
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
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <DatePicker
          id="newOverride"
          aria-label="Add an override for"
          placeholder="+ Add an override"
          value={newDate}
          onValueChange={setNewDate}
          weekStartsOn={weekStart}
          className="w-auto [&>button]:h-7 [&>button]:rounded-md [&>button]:bg-background [&>button]:px-2.5 [&>button]:text-foreground [&>button]:data-[empty=true]:text-foreground [&>button>svg]:hidden"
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
            Add override
          </Button>
        )}
        {taken && <p className="text-xs text-muted-foreground">That date already has an override.</p>}
      </div>
    </section>
  );
}
