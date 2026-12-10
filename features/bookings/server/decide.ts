import { eq, sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import { getDb, type Tx } from "@/db/client";
import { booking, eventType } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { enqueue } from "@/lib/jobs/enqueue";
import type { BookingFailure, BookingRow } from "./core";
import { acceptBooking, rejectBooking } from "./decisions";
import { bookingPagePath } from "./booking-path";
import { organizationAppUrl } from "@/lib/tenant/origin";

/**
 * A host's accept or reject (BKG-012) with everything that follows it: the booking job (emails,
 * calendars, webhooks) and, for a rejection, the link to book again. Shared by the dashboard's
 * Server Actions, the signed email links and the REST API (API-009). Not a "use server" module on
 * purpose: its functions take the host id from the caller and must never become Server Actions.
 */

export const DECISION_MESSAGES: Partial<Record<BookingFailure["code"], string>> = {
  NOT_PENDING: "This booking was already accepted, declined or cancelled.",
  NOT_FOUND: "This booking no longer exists.",
  NOT_ALLOWED: "No-shows can only be marked once the meeting has started.",
  IN_PAST: "This request's time has already passed. Decline it or ask the invitee to book again.",
};

function onDecided(decision: "accept" | "reject", rebookUrl?: string) {
  return async (tx: Tx, row: BookingRow) => {
    const cipher = cipherFromEnv(getEnv());
    const token = decision === "accept" && row.pendingTokenSealed ? cipher.decrypt(row.pendingTokenSealed, row.id) : null;
    await enqueue(
      "bookingProcess",
      {
        bookingId: row.id,
        event: decision === "accept" ? "accepted" : "rejected",
        ...(token && { sealedToken: cipher.encrypt(token) }),
        ...(row.recurringSeriesId && { seriesId: row.recurringSeriesId }),
        ...(rebookUrl && { rebookUrl }),
      },
      { db: fromDrizzle(tx, sql) },
    );
  };
}

async function rebookUrlFor(_hostUsername: string | null | undefined, bookingId: string): Promise<string | undefined> {
  const db = getDb();
  const [row] = await db
    .select({ eventTypeId: booking.eventTypeId, organizerId: booking.organizerId, hidden: eventType.hidden })
    .from(booking)
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .where(eq(booking.id, bookingId));
  if (!row || row.hidden) return undefined;
  const path = await bookingPagePath(db, row.eventTypeId, row.organizerId);
  return path ? `${await organizationAppUrl()}${path}` : undefined;
}

export async function applyDecision(input: { bookingId: string; hostId: string; hostUsername?: string | null; decision: "accept" | "reject"; reason?: string }) {
  const db = getDb();
  const now = Date.now();
  if (input.decision === "accept") {
    await acceptBooking(db, { bookingId: input.bookingId, hostId: input.hostId, now, onCommit: onDecided("accept") });
  } else {
    const rebookUrl = await rebookUrlFor(input.hostUsername, input.bookingId);
    await rejectBooking(db, { bookingId: input.bookingId, hostId: input.hostId, reason: input.reason, now, onCommit: onDecided("reject", rebookUrl) });
  }
}

