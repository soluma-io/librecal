import { and, eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { booking, bookingHost } from "@/db/schema";
import { tokenMatches } from "@/lib/ids";
import { ACTIVE, BookingFailure, type BookingRow } from "./core";
import type { CreateBookingInput } from "./create";
import { attendeeMayReschedule } from "./decisions";

/** The booking a reschedule replaces, and who may move it (EVT-017, API-009). */

/** A host may move a booking they organize or co-host (active `booking_host`). */
async function isActiveHost(tx: Tx, old: BookingRow, userId: string): Promise<boolean> {
  if (old.organizerId === userId) return true;
  const [row] = await tx
    .select({ userId: bookingHost.userId })
    .from(bookingHost)
    .where(and(eq(bookingHost.bookingId, old.id), eq(bookingHost.userId, userId), eq(bookingHost.active, true)));
  return Boolean(row);
}

/**
 * Locks and returns the booking to move. The attendee's manage token allows it before the start and
 * the reschedule cutoff (EVT-017). A host (`byHostId`, the REST API) skips the cutoff, as
 * `cancelByHost` does, but a started, recurring or seated booking still cannot be moved.
 */
export async function loadReschedulable(tx: Tx, input: Pick<CreateBookingInput, "eventType" | "reschedule" | "now">): Promise<BookingRow> {
  const et = input.eventType;
  const ref = input.reschedule!;
  const [old] = await tx.select().from(booking).where(eq(booking.uid, ref.uid)).for("update");
  const byHost = "byHostId" in ref;
  const trusted = old && (byHost ? await isActiveHost(tx, old, ref.byHostId) : tokenMatches(ref.token, old.manageTokenHash));
  const allowed =
    old &&
    trusted &&
    old.eventTypeId === et.id &&
    !old.recurringSeriesId &&
    !(byHost && et.seatsPerSlot) &&
    (ACTIVE as readonly string[]).includes(old.status) &&
    // An unpaid booking isn't moved: its payment would be left behind (PAY-003).
    old.status !== "awaiting_payment" &&
    old.startAt.getTime() > input.now;
  if (!allowed) throw new BookingFailure("RESCHEDULE_NOT_ALLOWED");
  if (!byHost && !attendeeMayReschedule(et, old.startAt.getTime(), input.now)) throw new BookingFailure("NOT_ALLOWED");
  return old;
}
