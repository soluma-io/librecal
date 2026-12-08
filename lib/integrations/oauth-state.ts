import { z } from "zod";
import type { Cipher } from "@/lib/crypto/encryption";

/**
 * OAuth "connect" state kept in an encrypted, short-lived cookie (docs/03-architecture/integrations.md):
 * binds the redirect to the signed-in user, the provider and the PKCE verifier (CSRF + code
 * injection protection).
 */

export const OAUTH_COOKIE = "meetpad_oauth";
/** The cookie's name before 0.21 (it lives ten minutes): still read, and cleared with the new one. */
export const LEGACY_OAUTH_COOKIE = "oc_oauth";
export const OAUTH_STATE_TTL_MS = 10 * 60_000;
const AAD = "meetpad:oauth-state";
/** The label of cookies sealed before the rename (they live ten minutes); still opened. */
const LEGACY_AAD = "opencalendar:oauth-state";

const stateSchema = z.object({
  state: z.string().min(16),
  verifier: z.string().min(43),
  provider: z.string(),
  userId: z.string(),
  expiresAt: z.number(),
});
export type OAuthState = z.infer<typeof stateSchema>;

/** The raw state cookie in a `Cookie` header: the Meetpad name first, then the older name. */
export function oauthCookieFrom(header: string | null): string | undefined {
  const pairs = header?.split(/;\s*/) ?? [];
  for (const name of [OAUTH_COOKIE, LEGACY_OAUTH_COOKIE]) {
    const pair = pairs.find((c) => c.startsWith(`${name}=`));
    if (pair) return pair.slice(name.length + 1);
  }
  return undefined;
}

export const sealOAuthState = (cipher: Cipher, value: OAuthState) => cipher.encrypt(JSON.stringify(value), AAD);

function open(cipher: Cipher, cookie: string): string {
  try {
    return cipher.decrypt(cookie, AAD);
  } catch {
    return cipher.decrypt(cookie, LEGACY_AAD);
  }
}

export type StateCheck =
  | { ok: true; state: OAuthState }
  | { ok: false; reason: "missing" | "tampered" | "expired" | "mismatch" };

/** Verifies the cookie against the callback's `state`, provider and the current session user. */
export function checkOAuthState(
  cipher: Cipher,
  cookie: string | undefined,
  expected: { state: string | null; provider: string; userId: string | undefined; now: number },
): StateCheck {
  if (!cookie) return { ok: false, reason: "missing" };
  let parsed: OAuthState;
  try {
    parsed = stateSchema.parse(JSON.parse(open(cipher, cookie)));
  } catch {
    return { ok: false, reason: "tampered" };
  }
  if (parsed.expiresAt < expected.now) return { ok: false, reason: "expired" };
  if (!expected.state || parsed.state !== expected.state || parsed.provider !== expected.provider || parsed.userId !== expected.userId) {
    return { ok: false, reason: "mismatch" };
  }
  return { ok: true, state: parsed };
}
