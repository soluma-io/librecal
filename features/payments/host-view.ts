import { formatMoney } from "@/lib/payments/money";

/** db/schema/payments.ts `payment_status`. */
export const PAYMENT_STATUSES = ["pending", "paid", "partially_refunded", "refunded", "expired", "failed"] as const;

/** What a host sees of a booking's payment (PAY-005): the dashboard and the REST API. */
export type HostPayment = {
  id: string;
  /** What was charged (the price, unless the provider charged something else). */
  amount: number;
  currency: string;
  status: (typeof PAYMENT_STATUSES)[number];
  refundedAmount: number;
  /** The price, when the provider charged something else; null otherwise. */
  expectedAmount: number | null;
  expectedCurrency: string | null;
  /** When the host or an administrator marked that charge as checked. */
  reviewedAt: Date | null;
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

/** Charged something other than the price, and nobody has marked it as checked yet. */
export const needsReview = (p: Pick<HostPayment, "expectedAmount" | "reviewedAt"> | null | undefined): boolean =>
  Boolean(p && p.expectedAmount !== null && p.reviewedAt === null);

/**
 * The booking row's chip: "Paid €50.00", "Refunded", "Partly refunded" or "Awaiting payment". A
 * payment that never came in has none: its booking was released, and the row says so already.
 * `review`: a "Check payment" chip goes beside it.
 */
export function paymentChip(
  p: HostPayment | null | undefined,
  locale: string,
): { state: Exclude<PaymentState, "notPaid">; amount: string; review: boolean } | null {
  if (!p) return null;
  const state = paymentState(p);
  return state === "notPaid" ? null : { state, amount: formatMoney(p.amount, p.currency, locale), review: needsReview(p) };
}

/**
 * The review note: what was charged and the price, formatted. `known` is false when the charge
 * reported could not be recorded (the amount still holds the price): the note then names the price only.
 */
export function paymentReview(
  p: Pick<HostPayment, "amount" | "currency" | "expectedAmount" | "expectedCurrency" | "reviewedAt">,
  locale: string,
): { charged: string; price: string; known: boolean } | null {
  if (!needsReview(p)) return null;
  const expectedCurrency = p.expectedCurrency ?? p.currency;
  return {
    charged: formatMoney(p.amount, p.currency, locale),
    price: formatMoney(p.expectedAmount!, expectedCurrency, locale),
    known: p.amount !== p.expectedAmount || p.currency !== expectedCurrency,
  };
}

/** The booking sheet's Payment line: the state with both amounts formatted. */
export function paymentLine(p: HostPayment, locale: string): { state: PaymentState; amount: string; refunded: string } {
  return { state: paymentState(p), amount: formatMoney(p.amount, p.currency, locale), refunded: formatMoney(p.refundedAmount, p.currency, locale) };
}

/** The REST API's `payment` object: the amounts in minor units, never the checkout link. */
export const apiPayment = (p: HostPayment | null | undefined) =>
  p
    ? {
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        refundedAmount: p.refundedAmount,
        expectedAmount: p.expectedAmount,
        expectedCurrency: p.expectedCurrency,
        reviewedAt: p.reviewedAt?.toISOString() ?? null,
      }
    : null;
