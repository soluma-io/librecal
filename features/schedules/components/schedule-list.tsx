import { ChevronRight, Clock } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/shell/empty-state";
import { Badge } from "@/components/ui/badge";

export type ScheduleRow = {
  id: string;
  name: string;
  isDefault: boolean;
  timeZone: string;
  /** "Mon – Fri · 09:00 – 17:00", in the viewer's language. */
  summary: string;
};

/** A schedule's own page. */
export const scheduleHref = (id: string) => `/availability/${id}`;

/**
 * Availability's list: one row per schedule, split by hairlines. The name (with "Default" on the
 * default one) over a muted summary of its days and hours, the time zone at the end; the whole row
 * opens the schedule.
 */
export function ScheduleList({ rows }: { rows: readonly ScheduleRow[] }) {
  const t = useTranslations("availability.list");
  if (rows.length === 0) {
    return (
      <EmptyState icon={Clock} title={t("emptyTitle")}>
        {t("emptyBody")}
      </EmptyState>
    );
  }
  return (
    <ul aria-label={t("label")} className="flex flex-col border-t border-border">
      {rows.map((row) => {
        const zone = row.timeZone.replaceAll("_", " ");
        return (
          <li key={row.id} data-testid="schedule-row">
            <Link
              href={scheduleHref(row.id)}
              className="flex min-h-[52px] items-center gap-3 border-b border-border px-2 py-2 outline-offset-[-2px] hover:bg-muted/50"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium">{row.name}</span>
                  {row.isDefault && <Badge variant="chip">{t("default")}</Badge>}
                </span>
                <span className="truncate text-[13px] text-muted-foreground">{row.summary}</span>
              </span>
              <span title={zone} className="max-w-[40%] shrink-0 truncate text-[13px] text-muted-foreground">
                {zone}
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={2} aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
