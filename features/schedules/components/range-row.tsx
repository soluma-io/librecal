"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { TimePicker } from "@/components/ui/time-picker";
import { cn } from "@/lib/cn";
import type { Range } from "../week";

/** 84 px time fields on the field fill, white while focused; 40 high on a phone. */
const TIME_CLASS =
  "w-[84px] rounded-md border-border bg-muted focus-visible:bg-background data-[size=default]:h-8 max-medium:data-[size=default]:h-10";

/** The schedule pages' small icon buttons: 28 px, 40 on a phone. */
export const ICON_BUTTON_CLASS = "text-muted-foreground hover:text-foreground max-medium:size-10";

/**
 * One "09:00 – 17:00" range: two time fields and a remove (×); `label` names the controls
 * ("Monday range 1"). `children` follow the remove (a day's add and copy buttons).
 */
export function RangeRow(props: {
  range: Range;
  label: string;
  onChange: (r: Range) => void;
  onRemove: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations("availability.range");
  return (
    <div className="flex items-center gap-1.5">
      <TimePicker
        aria-label={t("start", { label: props.label })}
        value={props.range.start}
        onValueChange={(start) => props.onChange({ ...props.range, start })}
        className={TIME_CLASS}
      />
      <span aria-hidden className="text-muted-foreground">
        –
      </span>
      <TimePicker
        aria-label={t("end", { label: props.label })}
        value={props.range.end}
        onValueChange={(end) => props.onChange({ ...props.range, end })}
        className={TIME_CLASS}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-bar"
        aria-label={t("remove", { label: props.label })}
        onClick={props.onRemove}
        className={cn(ICON_BUTTON_CLASS, "ml-0.5")}
      >
        <X aria-hidden />
      </Button>
      {props.children}
    </div>
  );
}
