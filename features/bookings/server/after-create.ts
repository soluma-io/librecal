import { eq, sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import type { Tx } from "@/db/client";
import { booking } from "@/db/schema";
import type { Cipher } from "@/lib/crypto/encryption";
import type { enqueue } from "@/lib/jobs/enqueue";
import type { CreatedBooking } from "./create";

/**
 * Side effects of a new booking, run inside its transaction (the booking page and the REST API
 * share it): seal the booker's manage token, keep the pending token, queue `bookingProcess`.
 */
export async function queueCreatedEffects(tx: Tx, result: CreatedBooking, deps: { cipher: Cipher; enqueue: typeof enqueue }): Promise<void> {
  const { cipher } = deps;
  const event = result.previous ? "rescheduled" : result.booking.status === "pending" ? "requested" : "created";
  // Seal the booker's manage token on every row (occurrences share it) so reminders can
  // carry working cancel/reschedule links (NTF-005). Seats have per-seat tokens: not sealed.
  if (!result.seat) {
    for (const row of result.series ?? [result.booking]) {
      await tx.update(booking).set({ manageTokenSealed: cipher.encrypt(result.token, row.id) }).where(eq(booking.id, row.id));
    }
  }
  // PAY-003: nothing goes out until the payment is confirmed (features/payments/server/service.ts).
  if (result.booking.status === "awaiting_payment") return;
  if (result.booking.status === "pending") {
    // Kept (encrypted) until the host decides, so the acceptance email can carry the manage link.
    await tx.update(booking).set({ pendingTokenSealed: cipher.encrypt(result.token, result.booking.id) }).where(eq(booking.id, result.booking.id));
  }
  await deps.enqueue(
    "bookingProcess",
    {
      bookingId: result.booking.id,
      event,
      previousBookingId: result.previous?.id,
      sealedToken: cipher.encrypt(result.token),
      // Seated events: only this seat (and the host) is emailed, even for the first seat.
      ...(result.seat && { seatAttendeeId: result.seat.id, seatJoined: Boolean(result.joined) }),
      ...(result.series && { seriesId: result.booking.recurringSeriesId! }),
    },
    { db: fromDrizzle(tx, sql) },
  );
}
