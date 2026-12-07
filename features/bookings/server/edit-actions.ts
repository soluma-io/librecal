"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { fromDrizzle } from "pg-boss";
import { z } from "zod";
import { getDb } from "@/db/client";
import { apiGuestsInput, apiLocationInput, BOOKING_EDIT_MESSAGES, guestOverLimit } from "@/features/api/server/booking-edits";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { LocationChoiceError } from "../location";
import { BookingFailure } from "./core";
import { addGuests, changeLocation, MAX_LOCATION_VALUE } from "./edit";
import { sessionActor } from "@/features/teams/server/actor";

const bookingIdSchema = z.string().min(1).max(64);

function refused(error: unknown): ActionState {
  if (error instanceof LocationChoiceError) return { status: "error", message: error.field === "phone" ? "A phone number is required for this location." : "Unknown location." };
  if (error instanceof BookingFailure) return { status: "error", message: BOOKING_EDIT_MESSAGES[error.code] ?? "This booking can't be changed that way." };
  throw error;
}

/**
 * The organizer, a host or a team admin changes where a booking happens (BKG-016); the service
 * authorizes. `payload` is `{ index, phone? }` or `{ kind, value }`. The invitation update, the
 * calendar change and the webhook follow from the job queued in the same transaction.
 */
export async function changeLocationAction(bookingId: string, payload: unknown): Promise<ActionState> {
  const user = await requireUser();
  const id = bookingIdSchema.safeParse(bookingId);
  const parsed = apiLocationInput.safeParse(payload);
  if (!id.success || !parsed.success) return { status: "error", message: "Invalid request." };
  try {
    await changeLocation(getDb(), {
      actorId: sessionActor(user),
      bookingId: id.data,
      location: parsed.data,
      now: Date.now(),
      jitsiBaseUrl: getEnv().JITSI_BASE_URL,
      onCommit: async (tx, row, previous) => {
        await enqueue(
          "bookingProcess",
          { bookingId: row.id, event: "updated", change: "location", previousLocation: previous && { kind: previous.kind, value: previous.value?.slice(0, MAX_LOCATION_VALUE) ?? null } },
          { db: fromDrizzle(tx, sql) },
        );
      },
    });
  } catch (error) {
    return refused(error);
  }
  revalidatePath("/bookings");
  return { status: "success", message: "The location was updated." };
}

/** The same people add guests (BKG-016); each address counts against the "listed as a guest" limit. `payload` is `{ emails }`. */
export async function addGuestsAction(bookingId: string, payload: unknown): Promise<ActionState> {
  const user = await requireUser();
  const id = bookingIdSchema.safeParse(bookingId);
  const parsed = apiGuestsInput.safeParse(payload);
  if (!id.success || !parsed.success) return { status: "error", message: "Enter between 1 and 10 valid email addresses." };
  if (await guestOverLimit(parsed.data.emails)) return { status: "error", message: "Too many bookings list this guest. Try again later." };
  try {
    const added = await addGuests(getDb(), {
      actorId: sessionActor(user),
      bookingId: id.data,
      emails: parsed.data.emails,
      now: Date.now(),
      onCommit: async (tx, row, rows) => {
        await enqueue("bookingProcess", { bookingId: row.id, event: "updated", change: "guests", addedAttendeeIds: rows.map((a) => a.id) }, { db: fromDrizzle(tx, sql) });
      },
    });
    revalidatePath("/bookings");
    return { status: "success", message: added.length ? `Added ${added.length} ${added.length === 1 ? "guest" : "guests"}.` : "Everyone is already on this booking." };
  } catch (error) {
    return refused(error);
  }
}
