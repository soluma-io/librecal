import { z } from "zod";
import { parseDate } from "@/lib/availability/tz";
import { dayCount } from "./range";

/** Insights filter (INS-001…003): inclusive local dates in the viewer's time zone. */

const isoDate = z.string().refine((d) => {
  try {
    parseDate(d);
    return true;
  } catch {
    return false;
  }
}, "Use YYYY-MM-DD");

/** Two years: past this the month buckets stop adding information and the scan keeps growing. */
export const MAX_RANGE_DAYS = 731;

/** Invalid dates are reported on their own field; here they must not throw. */
function spanOk(from: string, to: string): boolean {
  try {
    return dayCount(from, to) <= MAX_RANGE_DAYS;
  } catch {
    return true;
  }
}

export const insightsFilterSchema = z
  .object({
    from: isoDate,
    to: isoDate,
    teamId: z.string().max(64).nullable().default(null),
    memberId: z.string().max(64).nullable().default(null),
    eventTypeId: z.string().max(64).nullable().default(null),
    formId: z.string().max(64).nullable().default(null),
  })
  .refine((f) => f.from <= f.to, { message: "from must not be after to", path: ["to"] })
  .refine((f) => f.from > f.to || spanOk(f.from, f.to), { message: `At most ${MAX_RANGE_DAYS} days`, path: ["to"] });

export type InsightsFilter = z.infer<typeof insightsFilterSchema>;

export const INSIGHTS_KINDS = ["kpis", "over-time", "members", "event-types", "busiest", "cancellations", "routing-forms", "routing-routes", "routing-hosts"] as const;
export type InsightsKind = (typeof INSIGHTS_KINDS)[number];
