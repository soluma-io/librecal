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
  "teams:members:read",
  "teams:write",
  "bookings:create",
  "event_types:write",
  "schedules:read",
  "schedules:write",
  "slots:read",
  "webhooks:read",
  "webhooks:write",
  "routing_forms:read",
  "workflows:read",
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
  "teams:members:read": "See your teams, their members' names and email addresses, team event types with their hosts, and pending invitations",
  "teams:write": "Create, change and delete teams, members and invitations",
  "bookings:create":
    "Book, reschedule and reserve times on your event types and the team event types you host or administer, change locations and add guests (sends email to attendees)",
  "event_types:write": "Create, change and delete your event types and your teams' event types",
  "schedules:read": "See your schedules, out-of-office entries and booking limits",
  "schedules:write": "Change your schedules, out-of-office entries and booking limits",
  "slots:read": "See open times on event types you can book",
  "webhooks:read": "See your webhooks and their deliveries",
  "webhooks:write": "Create, change, test and delete webhooks",
  "routing_forms:read": "See your routing forms and their responses",
  "workflows:read": "See your workflows",
};

/** What a request without a scope list means: the seven scopes that existed before 0.9, frozen. */
export const DEFAULT_SCOPES: readonly ApiScope[] = ["profile:read", "event_types:read", "links:write", "bookings:read", "bookings:write", "meetings:write", "teams:read"];

export const isApiScope = (value: unknown): value is ApiScope => typeof value === "string" && (API_SCOPES as readonly string[]).includes(value);

/** Requested scopes, deduplicated in canonical order; unknown ones are dropped. Empty means the pre-0.9 defaults. */
export function normalizeScopes(requested: unknown): ApiScope[] {
  if (!Array.isArray(requested) || requested.length === 0) return [...DEFAULT_SCOPES];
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
