"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays, formatDate, isValidTimeZone, type LocalDate, localDateOf } from "@/lib/availability/tz";
import { formatDuration, prefers12Hour } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { bookerLocaleTag } from "@/lib/i18n/resolve";
import { useTimeZones } from "@/lib/use-time-zones";
import type { EmbedTarget } from "../target";
import { EmailCopyActions } from "./email-copy-actions";
import { EmailEmbedError, emailPreviewDocument, MAX_EMAIL_SLOTS, renderEmailEmbed } from "./email-html";
import { EmailSlotPicker } from "./email-slot-picker";
import { dayKey, groupByDay, toggleSlot } from "./selection";
import { useWeekSlots } from "./use-week-slots";

const NOTE_MAX = 500;

type Env = { appUrl: string; timeZone: string; locale: string; hour12: boolean; now: number };

/** Browser-only values, read once after mount so the first render matches the server's. */
function readEnv(appUrl: string | undefined, pageLocale: Locale): Env {
  let timeZone = "UTC";
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && isValidTimeZone(tz)) timeZone = tz;
  } catch {
    // keep UTC
  }
  // The page picks the catalog; the browser's full tag (en-GB, de-AT) still drives dates and the 12/24h default.
  const locale = bookerLocaleTag(pageLocale, navigator.language);
  return { appUrl: appUrl ?? window.location.origin, timeZone, locale, hour12: prefers12Hour(locale), now: Date.now() };
}

/**
 * Email embed (Cal.com-style): the sender picks free slots and copies a snapshot of them into an
 * email; each time links to the booking page on that start. Rendered as the "Email" tab of the
 * embed dialog.
 */
export function EmailEmbedPanel({
  target,
  appUrl,
}: {
  target: EmbedTarget;
  /** The instance's canonical URL (APP_URL); links must not depend on how the dashboard was reached. */ appUrl?: string;
}) {
  const t = useTranslations("embed.panel");
  if (!target.booking || target.booking.durations.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("notBookable")}</p>;
  }
  return <EmailEmbedEditor target={target} booking={target.booking} appUrl={appUrl} />;
}

type Booking = NonNullable<EmbedTarget["booking"]>;

function EmailEmbedEditor({ target, booking, appUrl }: { target: EmbedTarget; booking: Booking; appUrl?: string }) {
  const t = useTranslations("embed.panel");
  const locale = useLocale();
  const [env, setEnv] = useState<Env | null>(null);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const [hour12, setHour12] = useState(false);
  const [duration, setDuration] = useState(booking.durations[0] ?? 0);
  const [weekStart, setWeekStart] = useState<LocalDate | null>(null);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [note, setNote] = useState("");
  const timeZones = useTimeZones();

  useEffect(() => {
    const next = readEnv(appUrl, locale as Locale);
    /* eslint-disable react-hooks/set-state-in-effect -- one-time sync from browser APIs */
    setEnv(next);
    setTimeZone(next.timeZone);
    setHour12(next.hour12);
    setWeekStart(localDateOf(next.now, next.timeZone));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [appUrl, locale]);

  const week = useWeekSlots({ booking, duration, timeZone, weekStart });

  const days = useMemo(
    () => (weekStart ? Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)) : []),
    [weekStart],
  );
  const slotsByDay = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!timeZone) return map;
    for (const slot of week.slots) {
      const key = dayKey(Date.parse(slot), timeZone);
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return map;
  }, [week.slots, timeZone]);

  // Keep the active day inside the shown week, preferring the first day with free times.
  const dayKeys = days.map(formatDate);
  const shownDay =
    activeDay && dayKeys.includes(activeDay) && (week.status !== "ready" || slotsByDay.has(activeDay))
      ? activeDay
      : (dayKeys.find((d) => slotsByDay.has(d)) ?? dayKeys[0] ?? null);

  const prefs = useMemo(
    () => ({ locale: env?.locale ?? "en", timeZone: timeZone ?? "UTC", hour12 }),
    [env, timeZone, hour12],
  );

  const email = useMemo(() => {
    if (!env || !timeZone) return null;
    try {
      return renderEmailEmbed({
        appUrl: env.appUrl,
        target,
        duration,
        timeZone,
        locale: env.locale,
        hour12,
        days: groupByDay(selected, timeZone),
        note,
        maxSlots: MAX_EMAIL_SLOTS,
      });
    } catch (error) {
      if (error instanceof EmailEmbedError) return { error: error.message };
      throw error;
    }
  }, [env, target, duration, timeZone, hour12, selected, note]);

  if (!env || !timeZone || !weekStart) {
    return (
      <p className="text-sm text-muted-foreground" aria-busy="true">
        {t("loading")}
      </p>
    );
  }

  const changeWeek = (delta: -1 | 1) => {
    const next = addDays(weekStart, delta * 7);
    const today = localDateOf(Date.now(), timeZone);
    setWeekStart(formatDate(next) < formatDate(today) ? today : next);
    setActiveDay(null);
  };

  const changeTimeZone = (tz: string) => {
    if (!isValidTimeZone(tz)) return;
    setTimeZone(tz);
    setWeekStart(localDateOf(Date.now(), tz));
    setActiveDay(null);
  };

  const changeDuration = (value: string) => {
    const next = Number(value);
    if (!booking.durations.includes(next)) return;
    setDuration(next);
    setSelected([]); // slots of another duration differ
  };

  const today = formatDate(localDateOf(env.now, timeZone));
  const html = email && "html" in email ? email.html : "";
  const text = email && "text" in email ? email.text : "";

  return (
    // Laid out by its own width, not the window's: in the 400 px sheet it is one column even on a wide screen.
    <div className="@container/email">
      <div className="grid gap-6 @3xl/email:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            {booking.durations.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="email-embed-duration">{t("duration")}</Label>
                <Select value={String(duration)} onValueChange={changeDuration}>
                  <SelectTrigger id="email-embed-duration" className="w-full rounded-md">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {booking.durations.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {formatDuration(d, env.locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="col-span-2 row-start-2 flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="email-embed-tz">{t("timeZone")}</Label>
              <Combobox
                id="email-embed-tz"
                options={timeZoneOptions(timeZones.length ? timeZones : [timeZone])}
                value={timeZone}
                onValueChange={changeTimeZone}
                searchPlaceholder={t("searchTimeZones")}
                className="w-full rounded-md"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span id="email-embed-clock" className="text-sm leading-none font-medium">
                {t("clock")}
              </span>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-labelledby="email-embed-clock"
                value={hour12 ? "12" : "24"}
                onValueChange={(v) => v && setHour12(v === "12")}
              >
                <ToggleGroupItem value="12">{"12h"}</ToggleGroupItem>
                <ToggleGroupItem value="24">{"24h"}</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          <EmailSlotPicker
            days={days}
            canGoBack={formatDate(weekStart) > today}
            onWeek={changeWeek}
            activeDay={shownDay}
            onActiveDay={setActiveDay}
            slotsByDay={slotsByDay}
            selected={selected}
            limit={MAX_EMAIL_SLOTS}
            onToggle={(slot) => setSelected((prev) => toggleSlot(prev, slot, MAX_EMAIL_SLOTS))}
            week={week}
            prefs={prefs}
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground" aria-live="polite" data-testid="email-embed-count">
              {t("selectedCount", { count: selected.length, max: MAX_EMAIL_SLOTS })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-md"
              disabled={selected.length === 0}
              onClick={() => setSelected([])}
            >
              {t("clear")}
            </Button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email-embed-note">{t("note")}</Label>
            <Textarea
              id="email-embed-note"
              value={note}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
              placeholder={t("notePlaceholder")}
              className="rounded-md"
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <span id="email-embed-preview-label" className="text-sm font-medium">
            {t("preview")}
          </span>
          {email && "error" in email ? (
            <Alert variant="destructive">
              <AlertDescription>{t("cantBeEmbedded", { error: email.error })}</AlertDescription>
            </Alert>
          ) : (
            <iframe
              title={t("previewTitle")}
              sandbox=""
              srcDoc={emailPreviewDocument(html)}
              className="h-96 w-full rounded-md border border-border bg-white"
            />
          )}
          <EmailCopyActions html={html} text={text} disabled={!html || selected.length === 0} />
          {/* Manual fallback when the browser refuses clipboard access (and a way to inspect the source). */}
          {html && selected.length > 0 && (
            <details className="rounded-md border border-border text-sm">
              <summary className="cursor-pointer px-3 py-2 font-medium">{t("showHtml")}</summary>
              <Textarea
                readOnly
                aria-label={t("htmlLabel")}
                value={html}
                onFocus={(e) => e.currentTarget.select()}
                className="min-h-40 rounded-none border-0 border-t border-border font-mono text-xs"
              />
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
