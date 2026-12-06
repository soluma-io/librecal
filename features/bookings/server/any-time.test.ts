import { describe, expect, it } from "vitest";
import { isSlotAvailable } from "@/lib/availability";
import type { EventTypeInput, HostInput } from "@/lib/availability/types";
import { openAvailability } from "./any-time";

const MIN = 60_000;
const t = (iso: string) => Date.parse(iso);
const NOW = t("2026-10-01T00:00:00Z");

const event: EventTypeInput = { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 0, minNoticeMin: 24 * 60, horizon: { type: "rolling_days", days: 7 } };
const host: HostInput = {
  userId: "u1",
  schedule: { timeZone: "UTC", rules: [1, 2, 3, 4, 5].map((weekday) => ({ weekday: weekday as 1, start: "09:00", end: "12:00" })), overrides: [{ date: "2026-10-06", ranges: [] }] },
  bookings: [],
  ooo: [],
  holds: [],
};
const slot = (iso: string) => ({ start: t(iso), end: t(iso) + 60 * MIN });
const check = (e: EventTypeInput, h: HostInput, iso: string) => {
  const open = openAvailability(e, h);
  return isSlotAvailable(open.event, open.host, slot(iso), { now: NOW });
};

describe("openAvailability (BKG-017)", () => {
  it("opens working hours, weekends, blocked dates, minimum notice and the horizon", () => {
    expect(isSlotAvailable(event, host, slot("2026-10-08T22:00:00Z"), { now: NOW }).ok).toBe(false);
    expect(check(event, host, "2026-10-08T22:00:00Z")).toEqual({ ok: true });
    expect(check(event, host, "2026-10-10T21:00:00Z")).toEqual({ ok: true });
    expect(check(event, host, "2026-10-06T10:00:00Z")).toEqual({ ok: true });
    expect(check(event, host, "2026-12-08T10:00:00Z")).toEqual({ ok: true });
    expect(check(event, host, "2026-10-01T01:00:00Z")).toEqual({ ok: true });
  });

  it("lifts out of office", () => {
    const ooo = { ...host, ooo: [{ start: t("2026-10-08T00:00:00Z"), end: t("2026-10-09T00:00:00Z") }] };
    expect(isSlotAvailable(event, ooo, slot("2026-10-08T10:00:00Z"), { now: NOW }).ok).toBe(false);
    expect(check(event, ooo, "2026-10-08T10:00:00Z")).toEqual({ ok: true });
  });

  it("lifts a reached weekly limit, event and host scoped", () => {
    const b = { uid: "x", start: t("2026-10-08T09:00:00Z"), end: t("2026-10-08T10:00:00Z"), seatsTaken: 1 };
    const limited = { ...event, minNoticeMin: 0, horizon: { type: "unlimited" as const }, limits: { bookings: { week: 1 } } };
    const busy: HostInput = {
      ...host,
      sameTypeBookings: [b],
      limitScopes: [{ scope: "user", limits: { bookings: { week: 1 } }, bookings: [b] }],
    };
    expect(isSlotAvailable(limited, busy, slot("2026-10-08T11:00:00Z"), { now: NOW })).toEqual({ ok: false, reason: "limit_reached" });
    expect(check(limited, busy, "2026-10-08T11:00:00Z")).toEqual({ ok: true });
  });

  it("still refuses a slot overlapping a booking", () => {
    const withBooking: HostInput = { ...host, bookings: [{ uid: "x", start: t("2026-10-08T21:30:00Z"), end: t("2026-10-08T22:30:00Z"), bufferBeforeMin: 0, bufferAfterMin: 0 }] };
    expect(check(event, withBooking, "2026-10-08T22:00:00Z")).toEqual({ ok: false, reason: "booking_conflict" });
  });

  it("still refuses buffers, holds and external busy times", () => {
    const buffered = { ...event, bufferBeforeMin: 15 };
    const near: HostInput = { ...host, bookings: [{ uid: "x", start: t("2026-10-08T21:00:00Z"), end: t("2026-10-08T22:00:00Z"), bufferBeforeMin: 0, bufferAfterMin: 0 }] };
    expect(check(buffered, near, "2026-10-08T22:00:00Z").ok).toBe(false);
    const held: HostInput = { ...host, holds: [{ start: t("2026-10-08T22:00:00Z"), end: t("2026-10-08T23:00:00Z") }] };
    expect(check(event, held, "2026-10-08T22:00:00Z")).toEqual({ ok: false, reason: "slot_held" });
    const busy: HostInput = { ...host, externalBusy: [{ start: t("2026-10-08T22:00:00Z"), end: t("2026-10-08T22:30:00Z") }] };
    expect(check(event, busy, "2026-10-08T22:00:00Z")).toEqual({ ok: false, reason: "external_calendar_busy" });
  });

  it("does not change its inputs", () => {
    const snapshot = JSON.stringify([event, host]);
    openAvailability(event, host);
    expect(JSON.stringify([event, host])).toBe(snapshot);
  });
});
