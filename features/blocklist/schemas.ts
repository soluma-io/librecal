import { z } from "zod";
import { splitEntryLines } from "./matcher";

/** At most this many values in one save (a paste of several lines). */
export const MAX_ENTRIES_PER_ADD = 100;
export const MAX_REASON_LENGTH = 500;

/** The Add panel's payload (ADM-015): one kind, one or more values (lines, commas or spaces), an optional reason. */
export const addBlocklistSchema = z.object({
  kind: z.enum(["email", "domain"]),
  values: z
    .string()
    .max(30_000)
    .transform(splitEntryLines)
    .pipe(
      z
        .array(z.string())
        .min(1, "Enter at least one email address or domain.")
        .max(MAX_ENTRIES_PER_ADD, "Add at most 100 entries at a time."),
    ),
  reason: z.string().trim().max(MAX_REASON_LENGTH).default(""),
});

export const removeBlocklistSchema = z.object({ id: z.string().min(1).max(64) });
