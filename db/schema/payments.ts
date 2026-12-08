import { sql } from "drizzle-orm";
import { check, index, integer, pgEnum, pgTable, smallint, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { booking } from "./scheduling";

/** Payments (PAY-001…005, ADR-0016). One payment provider account per instance. */

export const paymentProvider = pgEnum("payment_provider", ["stripe"]);

/**
 * Lifecycle of one checkout: `pending` until the provider confirms; `paid`; `refunded` (in full)
 * or `partially_refunded`; `expired` when the booker never paid; `failed` for a declined
 * asynchronous payment.
 */
export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "partially_refunded", "refunded", "expired", "failed"]);

export const payment = pgTable(
  "payment",
  {
    id: text("id").primaryKey(),
    /**
     * Moves to the new booking when a paid booking is rescheduled. Null once the booking is gone
     * (its host's account or its event type was deleted): the record of the money stays, so
     * refunds, the expiry job and the provider's webhooks still find it (0.18.0).
     */
    bookingId: text("booking_id").references(() => booking.id, { onDelete: "set null" }),
    provider: paymentProvider("provider").notNull(),
    /** The provider's checkout id (Stripe: the Checkout Session id); null until the checkout opened (the hold is written first). */
    externalId: text("external_id"),
    /** The provider's id of the captured payment (Stripe: the PaymentIntent); refunds go against it. */
    externalPaymentId: text("external_payment_id"),
    /** Minor units (cents). */
    amount: integer("amount").notNull(),
    /** ISO 4217, upper case. */
    currency: text("currency").notNull(),
    status: paymentStatus("status").notNull().default("pending"),
    /** What goes back in total: Meetpad's refund decision, or more if refunded at the provider. */
    refundedAmount: integer("refunded_amount").notNull().default(0),
    /** What the provider has refunded so far (its reports and Meetpad's own sent refunds). */
    providerRefundedAmount: integer("provider_refunded_amount").notNull().default(0),
    /** Where the booker pays; only useful while `pending`. */
    checkoutUrl: text("checkout_url"),
    /** The slot is released when the booker hasn't paid by then (PAY-003). */
    holdUntil: timestamp("hold_until", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    /**
     * The booker's "your money goes back" email, sealed (AES-256-GCM, the row id as associated
     * data), kept while a checkout is open on a booking that is about to be deleted with its host:
     * a payment that still comes in is refunded, and this tells the booker (0.20.0). Cleared once
     * sent, and by maintenance once no payment can arrive any more.
     */
    refundNoticeSealed: text("refund_notice_sealed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("payment_provider_external_idx").on(t.provider, t.externalId),
    index("payment_booking_idx").on(t.bookingId),
    check("payment_amount_positive", sql`${t.amount} > 0`),
    check("payment_refund_range", sql`${t.refundedAmount} >= 0 AND ${t.refundedAmount} <= ${t.amount}`),
    check("payment_provider_refund_range", sql`${t.providerRefundedAmount} >= 0 AND ${t.providerRefundedAmount} <= ${t.amount}`),
  ],
);

/**
 * The provider account an administrator connected in Administration (ADM-011). The secrets are
 * sealed with the instance's encryption key; environment variables take precedence over this row.
 */
export const paymentSettings = pgTable(
  "payment_settings",
  {
    id: smallint("id").primaryKey().default(1),
    provider: paymentProvider("provider").notNull().default("stripe"),
    secretKeySealed: text("secret_key_sealed"),
    webhookSecretSealed: text("webhook_secret_sealed"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [check("payment_settings_singleton", sql`${t.id} = 1`)],
);

export type PaymentRow = typeof payment.$inferSelect;
