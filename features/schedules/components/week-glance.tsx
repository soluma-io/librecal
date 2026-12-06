import { useLocale, useTranslations } from "next-intl";
import { type Rule, weekGlance, weeklyHours, weeklyMinutes } from "../week";

/** Seven 24-hour bars on the muted ground with the weekly hours drawn in; `footer` follows the hour total. */
export function WeekGlance({
  rules,
  weekStart,
  footer,
}: {
  rules: readonly Rule[];
  weekStart: number;
  footer?: string;
}) {
  const t = useTranslations("availability.glance");
  const locale = useLocale();
  const minutes = weeklyMinutes(rules);
  const total = minutes > 0 ? t("hoursPerWeek", { hours: weeklyHours(minutes) }) : t("noHours");
  return (
    <section
      aria-labelledby="week-glance"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
    >
      <h2 id="week-glance" className="text-sm font-semibold">
        {t("title")}
      </h2>
      <ul className="flex flex-col gap-2">
        {weekGlance(rules, weekStart, locale).map((day) => (
          <li key={day.weekday} className="flex items-center gap-2">
            <span aria-hidden className="w-9 shrink-0 text-xs text-muted-foreground">
              {day.short}
            </span>
            <div
              role="img"
              aria-label={
                day.ranges.length
                  ? t("ranges", {
                      day: day.name,
                      ranges: day.ranges
                        .map((r) => t("rangeText", { start: r.start, end: r.end }))
                        .join(` ${t("and")} `),
                    })
                  : t("unavailable", { day: day.name })
              }
              className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-muted"
            >
              {day.bars.map((bar, i) => (
                <span
                  key={i}
                  className="absolute inset-y-0 rounded-full bg-primary"
                  style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{[total, footer].filter(Boolean).join(" · ")}</p>
    </section>
  );
}
