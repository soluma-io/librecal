/**
 * Links into the host's Bookings page. Pure: no database, no clock.
 */
import type { BookingRow } from "./server/core";
import type { BookingTab } from "./server/service";

/** The host's Bookings page with this booking open: what host-facing emails and the API link to. */
export const hostBookingUrl = (appUrl: string, uid: string) => `${appUrl}/bookings?booking=${encodeURIComponent(uid)}`;

/**
 * The Bookings page tab that lists a booking, mirroring `tabWhere`: cancelled and rejected ones under
 * Cancelled; active ones that have ended under Past; accepted and pending ones not yet ended under Upcoming
 * (which holds pending requests too). A booking still awaiting payment is in no tab until it ends.
 */
export function tabForBooking(status: BookingRow["status"], endAt: Date, now: number): BookingTab | null {
  if (status === "cancelled" || status === "rejected") return "cancelled";
  if (endAt.getTime() < now) return "past";
  return status === "accepted" || status === "pending" ? "upcoming" : null;
}
