import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed, expiring action links (BKG-012 one-click accept/reject in emails). The signature
 * binds the subject, the action and the expiry; the secret is derived from AUTH_SECRET with a
 * purpose label so it can't be confused with other uses of the key.
 */

export type SignedAction = { subject: string; action: string; expiresAt: number };

const LABEL = "meetpad:signed-link:v1";
/** The label links sent before the rename were signed with; they are still accepted until they expire. */
const LEGACY_LABEL = "opencalendar:signed-link:v1";

const key = (secret: string, label: string) => createHmac("sha256", secret).update(label).digest();

const sign = (secret: string, input: SignedAction, label: string) =>
  createHmac("sha256", key(secret, label)).update(`${input.subject}|${input.action}|${input.expiresAt}`).digest("base64url");

export function signAction(secret: string, input: SignedAction): string {
  return sign(secret, input, LABEL);
}

export function verifyAction(secret: string, input: SignedAction, signature: string | null | undefined, now: number): boolean {
  if (!signature || signature.length > 100 || !Number.isSafeInteger(input.expiresAt) || input.expiresAt < now) return false;
  const given = Buffer.from(signature);
  return [LABEL, LEGACY_LABEL].some((label) => {
    const expected = Buffer.from(sign(secret, input, label));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}
