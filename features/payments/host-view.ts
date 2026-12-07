import { formatMoney } from "@/lib/payments/money";

/** db/schema/payments.ts `payment_status`. */
export const PAYMENT_STATUSES = ["pending", "paid", "partially_refunded", "refunded", "expired", "failed"] as const;

/** What a host sees of a booking's payment (PAY-005): the dashboard and the REST API. */
export type HostPayment = {
  amount: number;
  currency: string;
  status: (typeof PAYMENT_STATUSES)[number];
  refundedAmount: number;
};

export type PaymentState = "paid" | "refunded" | "partlyRefunded" | "awaitingPayment" | "notPaid";

/** Which word a payment gets. A refund in progress counts as soon as it is asked for. */
export function paymentState(p: HostPayment): PaymentState {
  if (p.status === "pending") return "awaitingPayment";
  if (p.status === "expired" || p.status === "failed") return "notPaid";
  if (p.status === "refunded" || p.refundedAmount >= p.amount) return "refunded";
  if (p.status === "partially_refunded" || p.refundedAmount > 0) return "partlyRefunded";
  return "paid";
}

/**
 * The booking row's chip: "Paid €50.00", "Refunded", "Partly refunded" or "Awaiting payment". A
 * payment that never came in has none: its booking was released, and the row says so already.
 */
export function paymentChip(p: HostPayment | null | undefined, locale: string): { state: Exclude<PaymentState, "notPaid">; amount: string } | null {
  if (!p) return null;
  const state = paymentState(p);
  return state === "notPaid" ? null : { state, amount: formatMoney(p.amount, p.currency, locale) };
}

/** The booking sheet's Payment line: the state with both amounts formatted. */
export function paymentLine(p: HostPayment, locale: string): { state: PaymentState; amount: string; refunded: string } {
  return { state: paymentState(p), amount: formatMoney(p.amount, p.currency, locale), refunded: formatMoney(p.refundedAmount, p.currency, locale) };
}

/** The REST API's `payment` object: the amounts in minor units, never the checkout link. */
export const apiPayment = (p: HostPayment | null | undefined) =>
  p ? { amount: p.amount, currency: p.currency, status: p.status, refundedAmount: p.refundedAmount } : null;
