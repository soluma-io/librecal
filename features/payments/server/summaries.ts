import { desc, inArray } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { payment } from "@/db/schema";
import type { HostPayment } from "../host-view";

/**
 * The latest payment of each of these bookings, in one query (PAY-005): the bookings dashboard and
 * the REST API show a page of bookings at a time. Bookings without a payment are absent.
 */
export async function paymentsByBooking(db: Database | Tx, bookingIds: readonly string[]): Promise<Map<string, HostPayment>> {
  if (bookingIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([payment.bookingId], {
      bookingId: payment.bookingId,
      id: payment.id,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      refundedAmount: payment.refundedAmount,
      expectedAmount: payment.expectedAmount,
      expectedCurrency: payment.expectedCurrency,
      reviewedAt: payment.reviewedAt,
    })
    .from(payment)
    .where(inArray(payment.bookingId, [...bookingIds]))
    .orderBy(payment.bookingId, desc(payment.createdAt));
  // `bookingId` is never null here: the filter asks for these bookings.
  return new Map(rows.map(({ bookingId, ...p }) => [bookingId!, p]));
}
