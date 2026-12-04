import { z } from "zod";
import { parseDate } from "@/lib/availability/tz";

export const OOO_REASONS = ["unspecified", "vacation", "travel", "sick", "public_holiday"] as const;

const isoDate = z.string().refine((d) => {
  try {
    parseDate(d);
    return true;
  } catch {
    return false;
  }
}, "Use YYYY-MM-DD");

export const oooFormSchema = z
  .object({
    /** Inclusive local dates in the subject's profile time zone. */
    startDate: isoDate,
    endDate: isoDate,
    reason: z.enum(OOO_REASONS).default("unspecified"),
    notes: z.string().trim().max(280).nullable().default(null),
    forwardToUserId: z.string().min(1).max(64).nullable().default(null),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "End must be on or after start" });

export type OooForm = z.infer<typeof oooFormSchema>;
