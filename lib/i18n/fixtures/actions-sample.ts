import { z } from "zod";

const FAILURE_MESSAGES: Record<string, string> = { SLOT_UNAVAILABLE: "Sorry, that time was just taken. Please pick another one." };
export const schema = z.object({ name: z.string().min(1, "Name is required") });
export function check(raw: string) {
  if (!raw) return { ok: false, message: "Enter the endpoint URL" };
  return { status: "error", fieldErrors: { url: "Use an https:// address" } };
}
export const code = "SLOT_UNAVAILABLE"; // not sentence-like: ignored
export const logLine = "booking.created"; // not sentence-like: ignored
export const failure = FAILURE_MESSAGES;
