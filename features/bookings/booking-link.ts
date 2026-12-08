/**
 * Links into the host's Bookings page. Pure: no database, no clock.
 */
import type { BookingRow } from "./server/core";
import type { BookingTab } from "./server/service";

/** The host's Bookings page with this booking open: what host-facing emails and the API link to. */
export const hostBookingUrl = (appUrl: string, uid: string) => `${appUrl}/bookings?booking=${encodeURIComponent(uid)}`;

/**
 * The Bookings page tab that lists a booking, mirroring `tabWhere`: cancelled and rejected ones under
 * Cancelled; active ones that have ended under Past; active ones not yet ended under Upcoming (which holds
 * pending requests and bookings still awaiting payment too: both hold their time).
 */
export function tabForBooking(status: BookingRow["status"], endAt: Date, now: number): BookingTab | null {
  if (status === "cancelled" || status === "rejected") return "cancelled";
  if (endAt.getTime() < now) return "past";
  return status === "accepted" || status === "pending" || status === "awaiting_payment" ? "upcoming" : null;
}

/**
 * The Bookings page's notice after a host cancels. A booking still awaiting payment was confirmed to no one:
 * its checkout is closed and nobody is emailed (PAY-003), so the notice doesn't say the invitee was told.
 */
export function cancelNotice(payment: { status: string } | null): "cancelled" | "cancelledUnpaid" {
  return payment?.status === "pending" ? "cancelledUnpaid" : "cancelled";
}
