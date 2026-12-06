import type { Database } from "@/db/client";
import { type ApiResult, bad, good, invalid } from "@/features/api/server/event-types";
import { type ScheduleForm, scheduleFormSchema } from "@/features/schedules/schemas";
import {
  createSchedule,
  deleteSchedule,
  getSchedule,
  listSchedules,
  ScheduleError,
  setDefaultSchedule,
  updateSchedule,
} from "@/features/schedules/server/service";
import { type UserLimitsInput, userLimitsSchema } from "@/features/settings/schemas";
import { getUserLimits, saveUserLimits } from "@/features/settings/server/service";

/** Schedules and the caller's booking limits, as the REST API shows them (API-009). */

const NO_SCHEDULE = "No such schedule of yours.";
const FORM_KEYS = new Set(["name", "timeZone", "rules", "overrides"]);

/** `PUT /api/v1/me/booking-limits`: the dashboard's own schema, with unknown keys refused. */
export const bookingLimitsBody = userLimitsSchema.strict();

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const validId = (id: string) => id.length > 0 && id.length <= 64;

function scheduleFailure(error: unknown): ApiResult<never> {
  if (!(error instanceof ScheduleError)) throw error;
  if (error.code === "NOT_FOUND") return bad("not_found", NO_SCHEDULE);
  return bad("conflict", "This is your default schedule. Make another one the default first.");
}

export const listApiSchedules = (db: Database, userId: string) => listSchedules(db, userId);

export async function getApiSchedule(db: Database, userId: string, id: string) {
  return validId(id) ? getSchedule(db, userId, id) : null;
}

export async function createApiSchedule(db: Database, userId: string, body: unknown) {
  const parsed = scheduleFormSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const id = await createSchedule(db, userId, parsed.data);
  return good((await getSchedule(db, userId, id))!);
}

/** The stored form merged with the keys sent, then parsed; `isDefault: true` also makes it the default. */
export async function patchApiSchedule(db: Database, userId: string, id: string, body: unknown) {
  if (!isRecord(body)) return bad("validation_failed", "Send a JSON object.");
  const { isDefault, ...formKeys } = body;
  const unknown = Object.keys(formKeys).filter((key) => !FORM_KEYS.has(key));
  if (unknown.length) return bad("validation_failed", "Invalid body.", unknown.map((path) => ({ path, issue: "Unknown field" })));
  if (isDefault !== undefined && isDefault !== true) return bad("validation_failed", "Invalid body.", [{ path: "isDefault", issue: "Only true is accepted; make another schedule the default instead" }]);
  const current = validId(id) ? await getSchedule(db, userId, id) : null;
  if (!current) return bad("not_found", NO_SCHEDULE);
  const form: ScheduleForm = { name: current.name, timeZone: current.timeZone, rules: current.rules, overrides: current.overrides };
  const parsed = scheduleFormSchema.safeParse({ ...form, ...formKeys });
  if (!parsed.success) return invalid(parsed.error);
  try {
    await updateSchedule(db, userId, id, parsed.data);
    if (isDefault === true) await setApiDefaultSchedule(db, userId, id);
  } catch (error) {
    return scheduleFailure(error);
  }
  return good((await getSchedule(db, userId, id))!);
}

export async function setApiDefaultSchedule(db: Database, userId: string, id: string): Promise<ApiResult<null>> {
  try {
    await setDefaultSchedule(db, userId, id);
    return good(null);
  } catch (error) {
    return scheduleFailure(error);
  }
}

/** A schedule in use can go: its event types fall back to the default, as in the dashboard. */
export async function deleteApiSchedule(db: Database, userId: string, id: string): Promise<ApiResult<null>> {
  if (!validId(id)) return bad("not_found", NO_SCHEDULE);
  try {
    await deleteSchedule(db, userId, id);
    return good(null);
  } catch (error) {
    return scheduleFailure(error);
  }
}

export const getApiBookingLimits = (db: Database, userId: string) => getUserLimits(db, userId);

export async function putApiBookingLimits(db: Database, userId: string, body: unknown): Promise<ApiResult<UserLimitsInput>> {
  const parsed = bookingLimitsBody.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  await saveUserLimits(db, userId, parsed.data);
  return good(await getUserLimits(db, userId));
}
