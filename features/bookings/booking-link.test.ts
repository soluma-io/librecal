import { describe, expect, it } from "vitest";
import { hostBookingUrl, tabForBooking } from "./booking-link";

const NOW = Date.parse("2026-10-01T12:00:00Z");
const later = new Date(NOW + 60_000);
const earlier = new Date(NOW - 60_000);

describe("hostBookingUrl", () => {
  it("opens the booking on the host's Bookings page", () => {
    expect(hostBookingUrl("https://cal.example.com", "UID123")).toBe("https://cal.example.com/bookings?booking=UID123");
  });

  it("encodes the uid", () => {
    expect(hostBookingUrl("https://cal.example.com", "a b&c")).toBe("https://cal.example.com/bookings?booking=a%20b%26c");
  });
});

describe("tabForBooking (the Bookings page's tabs)", () => {
  it("lists cancelled and rejected bookings under Cancelled, whenever they were", () => {
    expect(tabForBooking("cancelled", later, NOW)).toBe("cancelled");
    expect(tabForBooking("rejected", earlier, NOW)).toBe("cancelled");
  });

  it("lists an active booking that has ended under Past", () => {
    expect(tabForBooking("accepted", earlier, NOW)).toBe("past");
    expect(tabForBooking("pending", earlier, NOW)).toBe("past");
    expect(tabForBooking("awaiting_payment", earlier, NOW)).toBe("past");
  });

  it("lists accepted and pending bookings that have not ended under Upcoming", () => {
    expect(tabForBooking("accepted", later, NOW)).toBe("upcoming");
    expect(tabForBooking("pending", later, NOW)).toBe("upcoming");
    expect(tabForBooking("accepted", new Date(NOW), NOW)).toBe("upcoming"); // ends right now: still upcoming
  });

  it("has no tab for a booking still awaiting payment", () => {
    expect(tabForBooking("awaiting_payment", later, NOW)).toBeNull();
  });
});
