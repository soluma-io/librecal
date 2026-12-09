import { describe, expect, it } from "vitest";
import type { BookingDetails } from "@/features/bookings/server/service";
import { buildBookingPayload, buildEnvelope, SUBSCRIBABLE_TRIGGERS, TRIGGER_LABELS, WEBHOOK_TRIGGERS, webhookEnvelopeSchema } from "./payload";

describe("OOO_CREATED and reserved triggers", () => {
  it("parses an OOO_CREATED envelope", () => {
    const envelope = buildEnvelope({
      id: "d1",
      trigger: "OOO_CREATED",
      createdAt: new Date("2026-10-05T10:00:00Z"),
      payload: {
        ooo: {
          id: "o1",
          user: { id: "u1", name: "Ada", username: "ada" },
          start: "2026-10-05T10:00:00.000Z",
          end: "2026-10-06T10:00:00.000Z",
          reason: "vacation",
          notes: null,
          forwardTo: { name: "Bob", username: "bob" },
          createdBy: null,
        },
      },
    });
    expect(webhookEnvelopeSchema.parse(envelope).trigger).toBe("OOO_CREATED");
  });

  it("makes LOCATION_UPDATED subscribable, with the old location in the booking payload", () => {
    expect(WEBHOOK_TRIGGERS).toContain("LOCATION_UPDATED");
    for (const t of ["LOCATION_UPDATED", "MEETING_STARTED", "OOO_CREATED", "FORM_SUBMITTED_NO_EVENT", "ROUTING_FORM_FALLBACK_HIT"]) expect(SUBSCRIBABLE_TRIGGERS).toContain(t);
    expect(TRIGGER_LABELS.LOCATION_UPDATED).toBe("Location changed");
    const payload = buildBookingPayload(details());
    const envelope = buildEnvelope({
      id: "d2",
      trigger: "LOCATION_UPDATED",
      createdAt: new Date("2026-10-05T10:00:00Z"),
      payload: { booking: { ...payload.booking, previousLocation: { kind: "in_person", value: "Main St 1" } } },
    });
    const parsed = webhookEnvelopeSchema.parse(JSON.parse(JSON.stringify(envelope)));
    expect(parsed.trigger).toBe("LOCATION_UPDATED");
    expect((parsed.payload as { booking: { previousLocation: unknown } }).booking.previousLocation).toEqual({ kind: "in_person", value: "Main St 1" });
    expect(webhookEnvelopeSchema.safeParse({ ...envelope, payload: { booking: { ...payload.booking, previousLocation: null } } }).success).toBe(true);
  });
});

const start = new Date("2026-10-05T10:00:00Z");
const end = new Date("2026-10-05T10:30:00Z");

function details(patch: Partial<BookingDetails["booking"]> = {}): BookingDetails {
  return {
    payment: null,
    booking: {
      id: "b1",
      uid: "uid1",
      manageTokenHash: "secret-hash",
      icalUid: "ical",
      sequence: 0,
      eventTypeId: "et1",
      organizerId: "u1",
      status: "accepted",
      title: "Intro",
      startAt: start,
      endAt: end,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      timeZone: "UTC",
      locationKind: "link",
      locationValue: "https://meet.example.com/x",
      notes: null,
      rescheduledFromId: null,
      rescheduled: false,
      rescheduleRequestedAt: null,
      rescheduleRequestMessage: null,
      cancellationReason: null,
      cancelledBy: null,
      cancelledAt: null,
      idempotencyKey: null,
      source: "web",
      responses: { company: "Acme" },
      utm: { utm_source: "news" },
      recurringSeriesId: null,
      hostNoShow: false,
      decidedAt: null,
      rejectionReason: null,
      createdAt: start,
      updatedAt: start,
      ...patch,
    } as BookingDetails["booking"],
    attendees: [
      {
        id: "a1",
        organizationId: "default",
        bookingId: "b1",
        name: "Grace",
        email: "grace@example.com",
        timeZone: "Europe/Istanbul",
        locale: "en",
        firstName: null,
        lastName: null,
        phone: null,
        isGuest: false,
        seatTokenHash: "seat-hash",
        responses: null,
        notes: null,
        noShow: true,
        createdAt: start,
      },
    ],
    eventType: {
      id: "et1",
      title: "Intro",
      slug: "intro",
      seatsPerSlot: null,
      seatsShowAttendees: false,
      disableCancelling: false,
      disableRescheduling: false,
      cancelCutoffMinutes: null,
      questions: [],
    },
    host: { id: "u1", name: "Ada", email: "ada@example.com", username: "ada", timeZone: "UTC", locale: "en", timeFormat: 24, image: null },
    hosts: [{ id: "u1", name: "Ada", email: "ada@example.com", username: "ada", timeZone: "UTC", locale: "en", timeFormat: 24, image: null }],
  };
}

describe("buildBookingPayload (API-005)", () => {
  it("maps booking details to the v1 schema without tokens", () => {
    const { booking } = buildBookingPayload(details(), { rescheduledFromUid: "old-uid" });
    expect(booking).toMatchObject({
      uid: "uid1",
      status: "accepted",
      start: "2026-10-05T10:00:00.000Z",
      end: "2026-10-05T10:30:00.000Z",
      location: { kind: "link", value: "https://meet.example.com/x" },
      responses: { company: "Acme" },
      utm: { utm_source: "news" },
      noShow: { host: false },
      eventType: { id: "et1", slug: "intro", title: "Intro" },
      organizer: { name: "Ada", email: "ada@example.com", timeZone: "UTC", username: "ada" },
      attendees: [{ name: "Grace", email: "grace@example.com", timeZone: "Europe/Istanbul", locale: "en", noShow: true, isGuest: false }],
      rescheduledFromUid: "old-uid",
    });
    expect(booking).not.toHaveProperty("cancellation");
    expect(JSON.stringify(booking)).not.toMatch(/hash|token/i);
  });

  it("adds cancellation and rejection details", () => {
    const cancelled = buildBookingPayload(details({ status: "cancelled", cancelledBy: "host", cancellationReason: "Sick", locationKind: null }));
    expect(cancelled.booking.cancellation).toEqual({ by: "host", reason: "Sick" });
    expect(cancelled.booking.location).toBeNull();
    const rejected = buildBookingPayload(details({ status: "rejected", rejectionReason: "Busy", utm: null }));
    expect(rejected.booking.rejectionReason).toBe("Busy");
    expect(rejected.booking.utm).toBeNull();
  });

  it("wraps payloads in a versioned envelope", () => {
    const envelope = buildEnvelope({ id: "d1", trigger: "BOOKING_CREATED", createdAt: start, payload: buildBookingPayload(details()) });
    expect(envelope).toMatchObject({ version: 1, id: "d1", trigger: "BOOKING_CREATED", createdAt: "2026-10-05T10:00:00.000Z" });
    expect(webhookEnvelopeSchema.parse(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);
    expect(buildEnvelope({ id: "d2", trigger: "PING", createdAt: start, payload: { ping: true, webhookId: "w1" } }).payload).toEqual({ ping: true, webhookId: "w1" });
  });
});

describe("BOOKING_REASSIGNED", () => {
  it("is subscribable and carries the previous organizer", () => {
    expect(SUBSCRIBABLE_TRIGGERS).toContain("BOOKING_REASSIGNED");
    const payload = buildBookingPayload(details(), { previousOrganizer: { id: "u0", name: "Bo", email: "bo@example.com" } });
    expect(payload.booking.previousOrganizer).toEqual({ id: "u0", name: "Bo", email: "bo@example.com" });
    const envelope = buildEnvelope({ id: "d1", trigger: "BOOKING_REASSIGNED", createdAt: start, payload });
    expect(webhookEnvelopeSchema.parse(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);
    expect(buildBookingPayload(details()).booking).not.toHaveProperty("previousOrganizer");
  });
});
