"use server";

import { revalidatePath } from "next/cache";
import { invalidateHostDisplayCache } from "@/features/bookings/server/host-data";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { getDb } from "@/db/client";
import { isValidTimeZone } from "@/lib/availability/tz";
import { requireUser } from "@/lib/auth/session";
import { profileSettingsPatchSchema, userLimitsSchema } from "../schemas";
import { saveUserLimits, setTimeZone, updateProfile } from "./service";

export type ProfileActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Partial<Record<string, string>>;
};

/**
 * Saves the settings given and only those (the Settings page saves each one as it changes, rule 13).
 * The patch is `{ field: value }`: text as typed, a switch as a boolean.
 */
export async function saveSettingsAction(patch: Record<string, unknown>): Promise<ProfileActionState> {
  const user = await requireUser();
  const parsed = profileSettingsPatchSchema.safeParse(patch);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] ?? "form"), issue.message]));
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors };
  }
  const result = await updateProfile(getDb(), user.id, parsed.data);
  if (!result.ok) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { username: "This username is already taken" } };
  }
  invalidatePublicContext(); // username / time zone feed the public booking context
  revalidatePath("/", "layout");
  return { status: "success", message: "Settings saved." };
}

/** Dashboard setup step: saves the time zone the browser reported. */
export async function setTimeZoneAction(timeZone: string): Promise<ProfileActionState> {
  const user = await requireUser();
  if (typeof timeZone !== "string" || timeZone === "UTC" || !isValidTimeZone(timeZone)) {
    return { status: "error", message: "We couldn't detect your time zone. Set it in Settings." };
  }
  await setTimeZone(getDb(), user.id, timeZone);
  invalidatePublicContext();
  revalidatePath("/", "layout");
  return { status: "success", message: "Time zone saved." };
}

/** Saves the signed-in user's own booking limits (TEAM-017); the payload is `{ bookingLimits, durationLimits }`. */
export async function saveLimitsAction(payload: unknown): Promise<ProfileActionState> {
  const user = await requireUser();
  const parsed = userLimitsSchema.safeParse(payload);
  if (!parsed.success) return { status: "error", message: "Enter whole numbers of at least 1." };
  await saveUserLimits(getDb(), user.id, parsed.data);
  invalidateHostDisplayCache(); // limits change which slots are offered
  revalidatePath("/", "layout");
  return { status: "success", message: "Limits saved." };
}
