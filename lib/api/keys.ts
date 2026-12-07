import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/ids";

/**
 * API scopes and app secrets. An admin installs an app with its scopes; its secret reads
 * `lc_app_<appId>_<secret>`, 32 random bytes of secret in base64url. Only the SHA-256 of the
 * secret part is stored.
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

export const isApiScope = (value: unknown): value is ApiScope => typeof value === "string" && (API_SCOPES as readonly string[]).includes(value);

/** The known scopes among `requested`, deduplicated, in canonical order; unknown ones are dropped. */
export function normalizeScopes(requested: unknown): ApiScope[] {
  if (!Array.isArray(requested)) return [];
  const wanted = new Set(requested.filter(isApiScope));
  return API_SCOPES.filter((s) => wanted.has(s));
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const APP_TOKEN_RE = new RegExp(`^lc_app_(${UUID})_([A-Za-z0-9_-]{43})$`);

export type NewAppSecret = { token: string; hash: string };

/** A fresh secret for the app `appId`: the token to show once and the hash to store. */
export function generateAppSecret(appId: string): NewAppSecret {
  const secret = randomBytes(32).toString("base64url");
  return { token: `lc_app_${appId}_${secret}`, hash: hashToken(secret) };
}

/** The app id and secret in a token of the app shape, or null. */
export function parseAppToken(token: string): { appId: string; secret: string } | null {
  const match = APP_TOKEN_RE.exec(token);
  return match ? { appId: match[1], secret: match[2] } : null;
}

/** The app token from an `Authorization: Bearer` header, or null when the header holds none. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  return APP_TOKEN_RE.test(match[1]) ? match[1] : null;
}

/**
 * A key of the old personal shape (`oc_live_<prefix>_<secret>`). Nothing issues or accepts these
 * any more; this stays only while a test still imports it, and goes with the `api_key` table.
 */
export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const prefix = randomBytes(6).toString("hex").slice(0, 8);
  const key = `oc_live_${prefix}_${randomBytes(32).toString("base64url")}`;
  return { key, prefix: `oc_live_${prefix}`, hash: hashToken(key) };
}
