/**
 * Normalizes a phone number to E.164: strips spaces, (), - and ., then accepts "+" and 7 to 15
 * digits with a non-zero first digit (the rule of PHONE_PATTERN in features/event-types/schemas.ts).
 * No country guessing: a number without "+" is refused.
 */
export function toE164(raw: string): string | null {
  const cleaned = raw.replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(cleaned) ? cleaned : null;
}
