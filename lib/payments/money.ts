import type { RefundPolicy } from "@/db/schema/scheduling";

/**
 * Prices are stored in minor units (cents) with an ISO 4217 code (PAY-002). The currencies are the
 * ones Stripe settles in most countries; `min` is the provider's smallest charge, in minor units.
 */
export const CURRENCIES = {
  EUR: { digits: 2, min: 50 },
  USD: { digits: 2, min: 50 },
  GBP: { digits: 2, min: 30 },
  CHF: { digits: 2, min: 50 },
  CAD: { digits: 2, min: 50 },
  AUD: { digits: 2, min: 50 },
  NZD: { digits: 2, min: 50 },
  SEK: { digits: 2, min: 300 },
  NOK: { digits: 2, min: 300 },
  DKK: { digits: 2, min: 250 },
  PLN: { digits: 2, min: 200 },
  CZK: { digits: 2, min: 1500 },
  SGD: { digits: 2, min: 50 },
  HKD: { digits: 2, min: 400 },
  INR: { digits: 2, min: 50 },
  BRL: { digits: 2, min: 50 },
  MXN: { digits: 2, min: 1000 },
  JPY: { digits: 0, min: 50 },
} as const satisfies Record<string, { digits: number; min: number }>;

export type Currency = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as Currency[];
/** Largest price an event type may ask for, in major units. */
export const MAX_PRICE_MAJOR = 100_000;

export const isCurrency = (code: string): code is Currency => Object.hasOwn(CURRENCIES, code);

export function currencyDigits(code: string): number {
  return isCurrency(code) ? CURRENCIES[code].digits : 2;
}

/** "12.50" (or "12,50") in `currency` to minor units; null when it isn't a plain amount. */
export function toMinorUnits(text: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  const normalized = text.trim().replace(",", ".");
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!pattern.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || 0);
}

/** Minor units to the editable text, e.g. 1250 EUR -> "12.50". */
export function fromMinorUnits(amount: number, currency: string): string {
  const digits = currencyDigits(currency);
  return digits === 0 ? String(amount) : (amount / 10 ** digits).toFixed(digits);
}

/** "€12.50" / "12,50 €" in the reader's locale. */
export function formatMoney(amount: number, currency: string, locale = "en"): string {
  const digits = currencyDigits(currency);
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
      amount / 10 ** digits,
    );
  } catch {
    return `${fromMinorUnits(amount, currency)} ${currency}`;
  }
}

export const HOUR_MS = 3_600_000;

/**
 * How much of a paid booking goes back (PAY-004), in minor units. Hosts, declines and the system
 * always refund in full; a booker's own cancellation follows the event type's policy, judged by
 * how long before the start they cancelled.
 */
export function refundAmount(input: {
  policy: RefundPolicy;
  paid: number;
  by: "attendee" | "host" | "system" | "rejected";
  startAt: number;
  cancelledAt: number;
}): number {
  const { policy, paid } = input;
  if (input.by !== "attendee") return paid;
  if (policy.kind === "full") return paid;
  if (policy.kind === "none") return 0;
  if (input.startAt - input.cancelledAt >= policy.hours * HOUR_MS) return paid;
  return Math.floor((paid * policy.latePercent) / 100);
}
