"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { DatePicker } from "@/components/ui/date-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** A chip: 28 px from 600 px; on a phone each one fills the row, 40 high (ui-shell.md §5, a filter row). */
const CONTROL = "h-7 w-auto gap-1.5 rounded-md border-dashed border-border bg-background px-2 text-sm font-normal max-medium:h-10 max-medium:w-full";
const STATIC = "flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-dashed border-border bg-background px-2 text-sm max-medium:h-10";

type Option = { id: string; label: string };

/**
 * The troubleshooter's inputs: event type, host and date. A change goes to the
 * URL at once, so the table is a plain page of that address. A personal event type has no choice
 * of host: it shows you. They sit above the table as a filter row.
 */
export function TroubleshootControls({
  eventTypes,
  eventTypeId,
  hosts,
  hostId,
  date,
  weekStart,
}: {
  eventTypes: Option[];
  eventTypeId: string;
  /** The hosts of a team event type; null for a personal one. */
  hosts: Option[] | null;
  hostId: string | undefined;
  date: string;
  weekStart: number;
}) {
  const router = useRouter();
  const t = useTranslations("availability.troubleshoot");
  const go = (changes: { eventType?: string; host?: string | null; date?: string }) => {
    const params = new URLSearchParams({ eventType: eventTypeId, date });
    if (hostId) params.set("host", hostId);
    if (changes.eventType) params.set("eventType", changes.eventType);
    if (changes.eventType) params.delete("host");
    if (changes.host) params.set("host", changes.host);
    if (changes.date) params.set("date", changes.date);
    router.push(`/availability/troubleshoot?${params.toString()}`);
  };

  return (
    <div role="group" aria-label={t("filtersLabel")} data-filter-row className="grid grid-cols-1 gap-2 medium:flex medium:flex-wrap medium:items-center">
      <Select value={eventTypeId} onValueChange={(eventType) => go({ eventType })}>
        <SelectTrigger data-chip className={CONTROL} aria-label={t("eventTypeAria", { label: eventTypes.find((et) => et.id === eventTypeId)?.label ?? "" })}>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="text-muted-foreground">{t("eventType")}</span>
            <span className="truncate"><SelectValue /></span>
          </span>
        </SelectTrigger>
        <SelectContent>
          {eventTypes.map((et) => (
            <SelectItem key={et.id} value={et.id}>
              {et.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hosts ? (
        <Select key={eventTypeId} value={hostId} onValueChange={(host) => go({ host })}>
          <SelectTrigger data-chip className={CONTROL} aria-label={t("hostAria", { label: hosts.find((h) => h.id === hostId)?.label ?? "" })}>
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="text-muted-foreground">{t("host")}</span>
              <span className="truncate"><SelectValue /></span>
            </span>
          </SelectTrigger>
          <SelectContent>
            {hosts.map((h) => (
              <SelectItem key={h.id} value={h.id}>
                {h.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span data-chip className={STATIC}>
          <span className="text-muted-foreground">{t("host")}</span> {t("you")}
        </span>
      )}
      <span data-chip className={`${STATIC} pr-0`}>
        <span className="text-muted-foreground">{t("date")}</span>
        <DatePicker
          id="troubleshoot-date"
          aria-label={t("dateAria")}
          value={date}
          weekStartsOn={weekStart}
          onValueChange={(next) => next && go({ date: next })}
          className="w-auto min-w-0 flex-1 medium:flex-none [&>button]:h-6 [&>button]:gap-1 [&>button]:border-0 [&>button]:bg-transparent [&>button]:pr-2 [&>button]:pl-0 [&>button]:text-foreground [&>button>svg]:hidden"
        />
      </span>
    </div>
  );
}
