import type { RefundPolicy } from "@/db/schema/scheduling";
import { formatMoney, refundAmount } from "@/lib/payments/money";

/**
 * What the booker's pages show about a paid booking (PAY-005). Pure: the page and the emails
 * feed it the booking and its payment summary.
 */

type PaymentLike = {
  amount: number;
  currency: string;
  status: "pending" | "paid" | "partially_refunded" | "refunded" | "expired" | "failed";
  refundedAmount: number;
};

type BookingLike = { status: string; cancelledBy: string | null };

/** The "Payment" fact: which wording, with the amounts already formatted in `locale`. */
export type PaymentFact = { key: "paid" | "refunded" | "partlyRefunded" | "due" | "notPaid"; amount: string; refunded: string };

/** `active`: false once the booking is cancelled, when a payment still pending will never be due. */
export function paymentFact(p: PaymentLike, locale: string, active = true): PaymentFact {
  const amount = formatMoney(p.amount, p.currency, locale);
  const refunded = formatMoney(p.refundedAmount, p.currency, locale);
  const key =
    p.status === "pending" && active
      ? "due"
      : p.status === "pending" || p.status === "expired" || p.status === "failed"
        ? "notPaid"
        : p.refundedAmount >= p.amount
          ? "refunded"
          : p.refundedAmount > 0
            ? "partlyRefunded"
            : "paid";
  return { key, amount, refunded };
}

/** The booking was released at the end of its hold because nobody paid (PAY-003). */
export function releasedUnpaid(b: BookingLike, p: PaymentLike | null): boolean {
  return b.status === "cancelled" && b.cancelledBy === "system" && (p?.status === "expired" || p?.status === "failed");
}

/** The checkout link while the booking still waits for its payment and the hold lasts; null otherwise. */
export function payNowUrl(
  b: BookingLike,
  p: (PaymentLike & { checkoutUrl: string | null; holdUntil: Date | null }) | null,
  now: number,
): string | null {
  if (b.status !== "awaiting_payment" || p?.status !== "pending" || !p.checkoutUrl || !p.holdUntil) return null;
  return p.holdUntil.getTime() > now ? p.checkoutUrl : null;
}

/**
 * What the booker gets back if they cancel now (PAY-004), in minor units; null when nothing was
 * paid or a refund was already made.
 */
export function refundIfCancelledNow(input: { payment: PaymentLike | null; policy: RefundPolicy; startAt: number; now: number }): number | null {
  const p = input.payment;
  if (!p || p.status !== "paid" || p.refundedAmount > 0) return null;
  return refundAmount({ policy: input.policy, paid: p.amount, by: "attendee", startAt: input.startAt, cancelledAt: input.now });
}

/** The amounts a booking email names: only for money that actually came in. */
export function paidMoney(p: PaymentLike | null): { amount: number; refunded: number; currency: string } | null {
  if (!p || (p.status !== "paid" && p.status !== "partially_refunded" && p.status !== "refunded")) return null;
  return { amount: p.amount, refunded: p.refundedAmount, currency: p.currency };
}
