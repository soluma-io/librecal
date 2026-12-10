import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db/client";
import { booking } from "@/db/schema";
import { LocationChoiceError } from "@/features/bookings/location";
import { BookingFailure } from "@/features/bookings/server/core";
import { addGuests, changeLocation, MAX_ADDED_GUESTS, MAX_LOCATION_VALUE } from "@/features/bookings/server/edit";
import { overLimit } from "@/lib/security/public-limits";
import { type BookingActionJobs } from "./booking-actions";
import { ApiWriteError, BLOCKED_GUEST } from "./booking-create";
import { getApiBooking } from "./bookings";
import { apiContext } from "./route-kit";
import type { TeamActor } from "@/features/teams/server/access";

/**
 * Editing an existing booking through the REST API (BKG-016): a new location, or more guests. The
 * same services and follow-up jobs as the dashboard's Server Actions. Not a "use server" module.
 */

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/, "Enter the number in international format, e.g. +14155550100"));

/** One of the event type's own locations (as on the booking page), or a free one. */
export const apiLocationInput = z.union([
  z.object({ index: z.number().int().min(0).max(10), phone: phone.optional() }).strict(),
  z
    .object({ kind: z.enum(["link", "in_person", "phone_host"]), value: z.string().trim().min(1).max(MAX_LOCATION_VALUE) })
    .strict()
    .refine((v) => v.kind !== "link" || /^https:\/\/\S+$/.test(v.value), { path: ["value"], message: "A link must start with https://" }),
]);
export const apiGuestsInput = z.object({ emails: z.array(email).min(1).max(MAX_ADDED_GUESTS) }).strict();

export type ApiLocationInput = z.infer<typeof apiLocationInput>;

export const BOOKING_EDIT_MESSAGES: Partial<Record<BookingFailure["code"], string>> = {
  NOT_FOUND: "No such booking of yours.",
  ALREADY_CANCELLED: "This booking is cancelled or was declined.",
  IN_PAST: "This booking is over.",
  NOT_ALLOWED: "A seated booking can't be edited: its attendees are separate seats.",
  TOO_MANY_GUESTS: "That would be more guests than this event type allows.",
  // ADM-015: only guests are added here, so the message names a guest.
  BLOCKED: BLOCKED_GUEST,
};

/** Turns the services' refusals into the API's. */
function refusal(error: unknown): never {
  if (error instanceof LocationChoiceError) {
    throw new ApiWriteError("validation_failed", error.field === "phone" ? "A phone number is required for this location." : "Unknown location.", [{ path: error.field === "phone" ? "phone" : "location", issue: "invalid" }]);
  }
  if (error instanceof BookingFailure) {
    if (error.code === "BLOCKED") throw new ApiWriteError("validation_failed", BLOCKED_GUEST, [{ path: "emails", issue: "not accepted" }]);
    throw new ApiWriteError(error.code === "NOT_FOUND" ? "not_found" : "conflict", BOOKING_EDIT_MESSAGES[error.code] ?? "This booking can't be changed that way.");
  }
  throw error;
}

async function idOf(db: Database, uid: string): Promise<string> {
  const [found] = uid && uid.length <= 64 ? await db.select({ id: booking.id }).from(booking).where(eq(booking.uid, uid)) : [];
  if (!found) throw new ApiWriteError("not_found", BOOKING_EDIT_MESSAGES.NOT_FOUND!);
  return found.id;
}

/** The booking as the API shows it, through its organizer: an admin who edits is not a host. */
async function viewOf(db: Database, bookingId: string, uid: string, now: number) {
  const [row] = await db.select({ organizerId: booking.organizerId }).from(booking).where(eq(booking.id, bookingId));
  const found = row ? await getApiBooking(db, row.organizerId, uid, { ...(await apiContext()), now }) : null;
  if (!found) throw new ApiWriteError("not_found", BOOKING_EDIT_MESSAGES.NOT_FOUND!);
  return found.view;
}

/** True when any address is over its "listed as a guest" limit; each address counts one hit. */
export async function guestOverLimit(emails: readonly string[]): Promise<boolean> {
  let over = false;
  for (const e of new Set(emails.map((x) => x.toLowerCase()))) over = (await overLimit("bookAsGuest", e)) || over;
  return over;
}

export async function changeApiLocation(
  db: Database,
  jobs: BookingActionJobs,
  input: { actorId: TeamActor; uid: string; location: ApiLocationInput; now: number; jitsiBaseUrl: string },
) {
  const bookingId = await idOf(db, input.uid);
  try {
    await changeLocation(db, {
      actorId: input.actorId,
      bookingId,
      location: input.location,
      now: input.now,
      jitsiBaseUrl: input.jitsiBaseUrl,
      onCommit: (tx, row, previous) =>
        jobs.bookingProcess(tx, {
          bookingId: row.id,
          event: "updated",
          change: "location",
          previousLocation: previous && { kind: previous.kind, value: previous.value?.slice(0, MAX_LOCATION_VALUE) ?? null },
        }),
    });
  } catch (error) {
    refusal(error);
  }
  return viewOf(db, bookingId, input.uid, input.now);
}

export async function addApiGuests(
  db: Database,
  jobs: BookingActionJobs,
  input: { actorId: TeamActor; uid: string; emails: string[]; now: number },
) {
  const bookingId = await idOf(db, input.uid);
  if (await guestOverLimit(input.emails)) throw new ApiWriteError("rate_limited", "Too many bookings list this guest. Try again later.");
  try {
    await addGuests(db, {
      actorId: input.actorId,
      bookingId,
      emails: input.emails,
      now: input.now,
      onCommit: (tx, row, added) => jobs.bookingProcess(tx, { bookingId: row.id, event: "updated", change: "guests", addedAttendeeIds: added.map((a) => a.id) }),
    });
  } catch (error) {
    refusal(error);
  }
  return viewOf(db, bookingId, input.uid, input.now);
}
