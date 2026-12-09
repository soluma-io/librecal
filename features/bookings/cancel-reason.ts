/** Who must give a reason to cancel a booking of the event type: nobody, the booker, the host, or both. */
export type CancellationReasonRequired = "none" | "attendee" | "host" | "both";

/**
 * Must this side give a reason to cancel? An API key and a team admin cancel as the host; a system
 * cancellation (e.g. account deletion) always carries its own reason and is never asked.
 */
export function cancelReasonRequired(setting: CancellationReasonRequired | null | undefined, by: "attendee" | "host" | "system"): boolean {
  if (by === "system" || !setting) return false;
  return setting === "both" || setting === by;
}

/** A required reason is missing: nothing but whitespace counts as none. */
export function missingCancelReason(setting: CancellationReasonRequired | null | undefined, by: "attendee" | "host" | "system", reason: string | null | undefined): boolean {
  return cancelReasonRequired(setting, by) && !reason?.trim();
}
