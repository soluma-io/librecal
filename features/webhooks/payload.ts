import { z } from "zod";
import type { BookingDetails } from "@/features/bookings/server/service";

/**
 * Webhook payload schema, version 1 (API-005). Documented in
 * docs/03-architecture/api-and-webhooks.md; any breaking change needs a new `version`.
 * Manage tokens and their hashes are never part of a payload.
 */

export const WEBHOOK_PAYLOAD_VERSION = 1;

export const WEBHOOK_TRIGGERS = [
  "BOOKING_CREATED",
  "BOOKING_REQUESTED",
  "BOOKING_CANCELLED",
  "BOOKING_RESCHEDULED",
  "BOOKING_REJECTED",
  /** A round-robin booking moved to another host (TEAM-011). */
  "BOOKING_REASSIGNED",
  "BOOKING_NO_SHOW_UPDATED",
  "MEETING_ENDED",
  /** Fires at a booking's start (API-014). */
  "MEETING_STARTED",
  /** An out-of-office entry was created (API-014). */
  "OOO_CREATED",
  /** A routing form sent the visitor to an event type, but no booking followed (API-014). */
  "FORM_SUBMITTED_NO_EVENT",
  /** A routing form submission matched no rule and used the fallback (API-014). */
  "ROUTING_FORM_FALLBACK_HIT",
  /** A booking's location changed (BKG-016); the payload carries the previous one. */
  "LOCATION_UPDATED",
  /** A booking of a paid event type was paid; fires next to BOOKING_CREATED or BOOKING_REQUESTED (PAY-005). */
  "BOOKING_PAID",
  /** Routing form response stored (RTE-005, API-001). */
  "FORM_SUBMITTED",
  /** Manual test delivery; never stored on a subscription. */
  "PING",
] as const;

export type WebhookTrigger = (typeof WEBHOOK_TRIGGERS)[number];

/** Triggers a subscription can choose (API-001). */
export const SUBSCRIBABLE_TRIGGERS = [
  "BOOKING_CREATED",
  "BOOKING_REQUESTED",
  "BOOKING_CANCELLED",
  "BOOKING_RESCHEDULED",
  "BOOKING_REJECTED",
  "BOOKING_REASSIGNED",
  "BOOKING_NO_SHOW_UPDATED",
  "MEETING_ENDED",
  "MEETING_STARTED",
  "OOO_CREATED",
  "FORM_SUBMITTED",
  "FORM_SUBMITTED_NO_EVENT",
  "ROUTING_FORM_FALLBACK_HIT",
  "LOCATION_UPDATED",
  "BOOKING_PAID",
] as const satisfies readonly WebhookTrigger[];

export type SubscribableTrigger = (typeof SUBSCRIBABLE_TRIGGERS)[number];

export const TRIGGER_LABELS: Record<SubscribableTrigger, string> = {
  BOOKING_CREATED: "Booking created",
  BOOKING_REQUESTED: "Booking requested (needs confirmation)",
  BOOKING_CANCELLED: "Booking cancelled",
  BOOKING_RESCHEDULED: "Booking rescheduled",
  BOOKING_REJECTED: "Booking declined",
  BOOKING_REASSIGNED: "Booking reassigned",
  BOOKING_NO_SHOW_UPDATED: "No-show updated",
  MEETING_ENDED: "Meeting ended",
  MEETING_STARTED: "Meeting started",
  OOO_CREATED: "Out of office created",
  FORM_SUBMITTED: "Routing form submitted",
  FORM_SUBMITTED_NO_EVENT: "Routing form submitted, no booking",
  ROUTING_FORM_FALLBACK_HIT: "Routing form fallback used",
  LOCATION_UPDATED: "Location changed",
  BOOKING_PAID: "Booking paid",
};

const responseValue = z.union([z.string(), z.array(z.string()), z.boolean(), z.number()]);

export const webhookBookingSchema = z.object({
  uid: z.string(),
  title: z.string(),
  status: z.enum(["accepted", "pending", "awaiting_payment", "cancelled", "rejected"]),
  start: z.string().datetime(),
  end: z.string().datetime(),
  timeZone: z.string(),
  location: z.object({ kind: z.string(), value: z.string().nullable() }).nullable(),
  responses: z.record(z.string(), responseValue),
  utm: z.record(z.string(), z.string()).nullable(),
  noShow: z.object({ host: z.boolean() }),
  eventType: z.object({ id: z.string(), slug: z.string(), title: z.string() }),
  organizer: z.object({ name: z.string(), email: z.string(), timeZone: z.string(), username: z.string() }),
  attendees: z.array(
    z.object({
      name: z.string(),
      email: z.string(),
      timeZone: z.string(),
      locale: z.string(),
      noShow: z.boolean(),
      isGuest: z.boolean(),
    }),
  ),
  rescheduledFromUid: z.string().optional(),
  cancellation: z.object({ by: z.enum(["attendee", "host", "system"]).nullable(), reason: z.string().nullable() }).optional(),
  rejectionReason: z.string().optional(),
  /** BOOKING_REASSIGNED: the host who handed the booking over. */
  previousOrganizer: z.object({ id: z.string(), name: z.string(), email: z.string() }).optional(),
  /** Paid event types (PAY-005): amounts in minor units, currency ISO 4217. */
  payment: z
    .object({
      amount: z.number().int(),
      currency: z.string(),
      status: z.enum(["pending", "paid", "partially_refunded", "refunded", "expired", "failed"]),
      refundedAmount: z.number().int(),
    })
    .optional(),
  /** LOCATION_UPDATED: where the booking was before (null: it had none). */
  previousLocation: z.object({ kind: z.string(), value: z.string().nullable() }).nullable().optional(),
});

export type WebhookBooking = z.infer<typeof webhookBookingSchema>;

export const bookingPayloadSchema = z.object({ booking: webhookBookingSchema });
const formActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("event_type"), eventTypeId: z.string() }),
  z.object({ kind: z.literal("external_url"), url: z.string() }),
  z.object({ kind: z.literal("message"), message: z.string() }),
]);

/** FORM_SUBMITTED (API-001, RTE-005): what was answered and where the visitor was routed. */
export const formSubmittedPayloadSchema = z.object({
  form: z.object({ id: z.string(), name: z.string() }),
  response: z.object({
    id: z.string(),
    answers: z.record(z.string(), z.union([z.string(), z.array(z.string()), z.number()])),
    matchedRuleId: z.string().nullable(),
    action: formActionSchema,
    submittedAt: z.string().datetime(),
  }),
});

/** OOO_CREATED (API-014). */
export const oooPayloadSchema = z.object({
  ooo: z.object({
    id: z.string(),
    user: z.object({ id: z.string(), name: z.string(), username: z.string() }),
    start: z.string().datetime(),
    end: z.string().datetime(),
    reason: z.string().nullable(),
    notes: z.string().nullable(),
    forwardTo: z.object({ name: z.string(), username: z.string() }).nullable(),
    createdBy: z.object({ name: z.string() }).nullable(),
  }),
});

export const pingPayloadSchema = z.object({ ping: z.literal(true), webhookId: z.string() });

export const webhookEnvelopeSchema = z.object({
  version: z.literal(WEBHOOK_PAYLOAD_VERSION),
  id: z.string(),
  trigger: z.enum(WEBHOOK_TRIGGERS),
  createdAt: z.string().datetime(),
  payload: z.union([bookingPayloadSchema, formSubmittedPayloadSchema, oooPayloadSchema, pingPayloadSchema]),
});

export type WebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;
export type BookingPayload = z.infer<typeof bookingPayloadSchema>;
export type FormSubmittedPayload = z.infer<typeof formSubmittedPayloadSchema>;
export type OooPayload = z.infer<typeof oooPayloadSchema>;
export type PingPayload = z.infer<typeof pingPayloadSchema>;

/** Extra facts not in `BookingDetails` (looked up by the emitter). */
export type BookingPayloadExtras = { rescheduledFromUid?: string; previousOrganizer?: { id: string; name: string; email: string } };

/** Builds the `payload` object for a booking trigger. Pure: no I/O, no secrets. */
export function buildBookingPayload(details: BookingDetails, extras: BookingPayloadExtras = {}): BookingPayload {
  const { booking: b, attendees, eventType, host } = details;
  const booking: WebhookBooking = {
    uid: b.uid,
    title: b.title,
    status: b.status,
    start: b.startAt.toISOString(),
    end: b.endAt.toISOString(),
    timeZone: b.timeZone,
    location: b.locationKind ? { kind: b.locationKind, value: b.locationValue ?? null } : null,
    responses: { ...(b.responses ?? {}) },
    utm: b.utm ? { ...b.utm } : null,
    noShow: { host: b.hostNoShow },
    eventType: { id: eventType.id, slug: eventType.slug, title: eventType.title },
    organizer: { name: host.name, email: host.email, timeZone: host.timeZone, username: host.username },
    attendees: attendees.map((a) => ({
      name: a.name,
      email: a.email,
      timeZone: a.timeZone,
      locale: a.locale,
      noShow: a.noShow,
      isGuest: a.isGuest,
    })),
    ...(extras.rescheduledFromUid ? { rescheduledFromUid: extras.rescheduledFromUid } : {}),
    ...(b.status === "cancelled" ? { cancellation: { by: b.cancelledBy ?? null, reason: b.cancellationReason ?? null } } : {}),
    ...(extras.previousOrganizer ? { previousOrganizer: extras.previousOrganizer } : {}),
    ...(b.status === "rejected" && b.rejectionReason ? { rejectionReason: b.rejectionReason } : {}),
    ...(details.payment
      ? { payment: { amount: details.payment.amount, currency: details.payment.currency, status: details.payment.status, refundedAmount: details.payment.refundedAmount } }
      : {}),
  };
  return bookingPayloadSchema.parse({ booking });
}

export function buildEnvelope(input: { id: string; trigger: WebhookTrigger; createdAt: Date; payload: BookingPayload | FormSubmittedPayload | OooPayload | PingPayload }): WebhookEnvelope {
  return webhookEnvelopeSchema.parse({
    version: WEBHOOK_PAYLOAD_VERSION,
    id: input.id,
    trigger: input.trigger,
    createdAt: input.createdAt.toISOString(),
    payload: input.payload,
  });
}
