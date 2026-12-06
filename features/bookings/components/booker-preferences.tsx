"use client";

import { ChevronDown, Globe } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isValidTimeZone } from "@/lib/availability/tz";
import { cn } from "@/lib/cn";

/** The one-line summary of the booker's zone and clock that opens the full controls in a narrow booker. */
export function ZoneSummary({ zone, hour12, open, onToggle, className }: {
  zone: string;
  hour12: boolean;
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const t = useTranslations("booking");
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="booker-preferences"
      onClick={onToggle}
      className={cn("flex min-h-6 min-w-0 items-center gap-1.5 text-left text-sm text-muted-foreground hover:text-foreground", className)}
    >
      <Globe className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">
        {zone.replaceAll("_", " ")} · {hour12 ? t("prefs.h12") : t("prefs.h24")}
      </span>
      <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
    </button>
  );
}

type Props = {
  lockTimeZone: string | null;
  tzInput: string;
  timeZones: string[];
  hour12: boolean;
  /** Whether the controls are open in a narrow booker (a wide one always shows them). */
  open: boolean;
  /**
   * The summary that opens them, when it sits here; null when the booking details show it in their
   * header (a phone), where the controls then follow the booker's width instead of this panel's.
   */
  summary: ReactNode | null;
  onTzInput: (value: string) => void;
  onTimeZone: (timeZone: string) => void;
  onHour12: (hour12: boolean) => void;
};

/**
 * Time zone picker and 12h/24h toggle above the calendar (BKG-003, EVT-017). In a narrow booker
 * (phones, small embeds) they fold behind a one-line summary, so the days start higher on the
 * screen; wide panels always show them.
 */
export function BookerPreferences(props: Props) {
  const { hour12, open, summary } = props;
  const t = useTranslations("booking");
  return (
    <div
      className={cn(
        "mb-3 @max-2xl/booker:mb-0 @max-2xl/booker:border-b @max-2xl/booker:border-border @max-2xl/booker:px-4 @max-2xl/booker:py-2",
        summary ? "@xl/panel:mb-4" : cn("@xl/booker:mb-4", !open && "hidden @xl/booker:block"),
      )}
    >
      {summary}
      <div
        id="booker-preferences"
        className={cn(
          "flex-wrap items-end gap-3",
          summary ? "@xl/panel:flex @xl/panel:items-center" : "@xl/booker:flex @xl/booker:items-center",
          open ? "flex" : "hidden",
          open && summary && "mt-2",
        )}
      >
        {props.lockTimeZone ? (
          <p className="flex items-center gap-1 text-sm">
            <Globe className="size-4" aria-hidden /> {t("prefs.timesIn", { zone: props.lockTimeZone.replaceAll("_", " ") })}
          </p>
        ) : (
          <div
            className={cn(
              "flex w-full flex-col gap-1.5",
              summary
                ? "@xl/panel:w-auto @xl/panel:flex-row @xl/panel:items-center @xl/panel:gap-2"
                : "@xl/booker:w-auto @xl/booker:flex-row @xl/booker:items-center @xl/booker:gap-2",
            )}
          >
            <Label htmlFor="tz" className="gap-1">
              <Globe className="size-4" aria-hidden /> {t("prefs.timeZone")}
            </Label>
            <Input
              id="tz"
              list="tz-options"
              value={props.tzInput}
              className={cn("h-8 w-full", summary ? "@xl/panel:w-64" : "@xl/booker:w-64")}
              onChange={(e) => {
                props.onTzInput(e.target.value);
                if (isValidTimeZone(e.target.value) && props.timeZones.includes(e.target.value))
                  props.onTimeZone(e.target.value);
              }}
            />
            <datalist id="tz-options">
              {props.timeZones.map((tz) => (
                <option key={tz} value={tz} />
              ))}
            </datalist>
          </div>
        )}
        <div role="group" aria-label={t("prefs.clockFormat")} className="flex">
          <Button
            type="button"
            size="sm"
            variant={hour12 ? "default" : "outline"}
            aria-pressed={hour12}
            className="rounded-r-none"
            onClick={() => props.onHour12(true)}
          >
            {t("prefs.h12")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={!hour12 ? "default" : "outline"}
            aria-pressed={!hour12}
            className="rounded-l-none"
            onClick={() => props.onHour12(false)}
          >
            {t("prefs.h24")}
          </Button>
        </div>
      </div>
    </div>
  );
}
