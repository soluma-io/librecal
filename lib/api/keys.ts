import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/ids";

/**
 * Personal API keys (API-007): `oc_live_<prefix>_<secret>`, 32 random bytes of secret. Only the
 * SHA-256 of the whole key is stored, with the prefix for display.
 */

export const API_SCOPES = [
  "profile:read",
  "event_types:read",
  "links:write",
  "bookings:read",
  "bookings:write",
  "meetings:write",
  "teams:read",
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

/** What each scope lets an app do, for the consent page and the settings list. */
export const SCOPE_LABELS: Record<ApiScope, string> = {
  "profile:read": "See your name, email address, username and time zone",
  "event_types:read": "See your event types and their booking links",
  "links:write": "Create one-time booking links",
  "bookings:read": "See your bookings and who booked them",
  "bookings:write": "Accept, decline and cancel bookings, ask for a new time, mark no-shows",
  "meetings:write": "Create, move and cancel meeting rooms for you",
  "teams:read": "See the bookings of teams you administer",
};

export const isApiScope = (value: unknown): value is ApiScope => typeof value === "string" && (API_SCOPES as readonly string[]).includes(value);

/** Requested scopes, deduplicated in canonical order; unknown ones are dropped. Empty means all. */
export function normalizeScopes(requested: unknown): ApiScope[] {
  if (!Array.isArray(requested) || requested.length === 0) return [...API_SCOPES];
  const wanted = new Set(requested.filter(isApiScope));
  return API_SCOPES.filter((s) => wanted.has(s));
}

const KEY_RE = /^oc_live_([A-Za-z0-9]{8})_([A-Za-z0-9_-]{43})$/;
const ALPHANUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function alphanumeric(length: number): string {
  // 62 symbols; rejection sampling keeps them uniform.
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < 248 && out.length < length) out += ALPHANUM[byte % 62];
    }
  }
  return out;
}

export type NewApiKey = { key: string; prefix: string; hash: string };

export function generateApiKey(): NewApiKey {
  const prefix = alphanumeric(8);
  const key = `oc_live_${prefix}_${randomBytes(32).toString("base64url")}`;
  return { key, prefix: `oc_live_${prefix}`, hash: hashToken(key) };
}

/** The key from an `Authorization: Bearer` header, or null when the header holds none. */
export function bearerKey(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  return KEY_RE.test(match[1]) ? match[1] : null;
}
