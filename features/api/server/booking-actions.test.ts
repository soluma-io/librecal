import { describe, expect, it } from "vitest";
import { messageInput, reasonInput } from "./booking-actions";
import { bookingActions } from "./bookings";

const NOW = Date.parse("2026-10-01T10:10:00Z");
const row = (status: string, start: string, end: string, extra: Partial<{ recurringSeriesId: string | null; manageTokenSealed: string | null }> = {}) => ({
  status: status as "accepted",
  startAt: new Date(start),
  endAt: new Date(end),
  recurringSeriesId: null,
  manageTokenSealed: "sealed",
  ...extra,
});
const open = { disableRescheduling: false, seatsPerSlot: null };

describe("what a host can do with a booking (API-009)", () => {
  it("offers cancel and a new time for what is still ahead", () => {
    expect(bookingActions(row("accepted", "2026-10-02T09:00:00Z", "2026-10-02T09:30:00Z"), open, NOW)).toEqual({ confirm: false, reject: false, cancel: true, requestReschedule: true, noShow: false });
    expect(bookingActions(row("pending", "2026-10-02T09:00:00Z", "2026-10-02T09:30:00Z"), open, NOW)).toEqual({ confirm: true, reject: true, cancel: true, requestReschedule: true, noShow: false });
  });

  it("keeps to the invitee's own rules for moving a booking", () => {
    const b = row("accepted", "2026-10-02T09:00:00Z", "2026-10-02T09:30:00Z");
    expect(bookingActions(b, { disableRescheduling: true, seatsPerSlot: null }, NOW).requestReschedule).toBe(false);
    expect(bookingActions(b, { disableRescheduling: false, seatsPerSlot: 5 }, NOW).requestReschedule).toBe(false);
    expect(bookingActions({ ...b, recurringSeriesId: "s1" }, open, NOW).requestReschedule).toBe(false);
    expect(bookingActions({ ...b, manageTokenSealed: null }, open, NOW).requestReschedule).toBe(false);
  });

  it("offers a no-show mark from the start on, and nothing else once it is over", () => {
    expect(bookingActions(row("accepted", "2026-10-01T10:00:00Z", "2026-10-01T10:30:00Z"), open, NOW)).toMatchObject({ cancel: true, noShow: true });
    expect(bookingActions(row("accepted", "2026-09-29T10:00:00Z", "2026-09-29T10:30:00Z"), open, NOW)).toEqual({ confirm: false, reject: false, cancel: false, requestReschedule: false, noShow: true });
    expect(bookingActions(row("pending", "2026-10-01T10:00:00Z", "2026-10-01T10:30:00Z"), open, NOW)).toMatchObject({ confirm: false, reject: true });
    expect(bookingActions(row("cancelled", "2026-10-02T09:00:00Z", "2026-10-02T09:30:00Z"), open, NOW)).toEqual({ confirm: false, reject: false, cancel: false, requestReschedule: false, noShow: false });
  });

  it("takes a short reason or message and nothing else", () => {
    expect(reasonInput.parse({ reason: "  Out sick " })).toEqual({ reason: "Out sick" });
    expect(reasonInput.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(messageInput.safeParse({ message: "ok", bookingId: "other" }).success).toBe(false);
    expect(messageInput.parse({})).toEqual({});
  });
});
