import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { Database } from "@/db/client";
import { apiKey, user } from "@/db/schema";
import { getDb } from "@/db/client";
import { hashToken } from "@/lib/ids";
import { type ApiScope, bearerKey } from "./keys";
import { fail } from "./respond";

/** API-010: requests per key and minute (in this process; one web instance here). */
export const API_RATE_LIMIT = 120;
const WINDOW_MS = 60_000;
/** last_used_at is written at most this often per key. */
const TOUCH_MS = 60_000;

export type ApiCaller = {
  keyId: string;
  keyName: string;
  scopes: ApiScope[];
  user: { id: string; name: string; email: string; username: string | null; timeZone: string; locale: string; weekStart: number; timeFormat: number };
  rate: { limit: number; remaining: number; resetSeconds: number };
};

const buckets = new Map<string, { start: number; count: number }>();

export function takeApiRate(keyId: string, now = Date.now()): ApiCaller["rate"] & { ok: boolean } {
  let bucket = buckets.get(keyId);
  if (!bucket || now - bucket.start >= WINDOW_MS) {
    if (buckets.size > 10_000) buckets.clear();
    bucket = { start: now, count: 0 };
    buckets.set(keyId, bucket);
  }
  bucket.count += 1;
  const resetSeconds = Math.max(1, Math.ceil((bucket.start + WINDOW_MS - now) / 1000));
  return { ok: bucket.count <= API_RATE_LIMIT, limit: API_RATE_LIMIT, remaining: Math.max(0, API_RATE_LIMIT - bucket.count), resetSeconds };
}

/** Test helper. */
export function resetApiRates(): void {
  buckets.clear();
}

export function rateHeaders(rate: ApiCaller["rate"]): Record<string, string> {
  return { "RateLimit-Limit": String(rate.limit), "RateLimit-Remaining": String(rate.remaining), "RateLimit-Reset": String(rate.resetSeconds) };
}

/** The key's owner and scopes, or null for a missing, unknown, revoked or expired key. */
export async function findCaller(db: Database, key: string, now: number): Promise<Omit<ApiCaller, "rate"> | null> {
  const [row] = await db
    .select({ key: apiKey, user })
    .from(apiKey)
    .innerJoin(user, eq(user.id, apiKey.userId))
    .where(and(eq(apiKey.keyHash, hashToken(key)), isNull(apiKey.revokedAt), or(isNull(apiKey.expiresAt), gt(apiKey.expiresAt, new Date(now)))));
  if (!row || row.user.disabledAt) return null;
  if (!row.key.lastUsedAt || now - row.key.lastUsedAt.getTime() > TOUCH_MS) {
    await db.update(apiKey).set({ lastUsedAt: new Date(now) }).where(eq(apiKey.id, row.key.id));
  }
  const u = row.user;
  return {
    keyId: row.key.id,
    keyName: row.key.name,
    scopes: row.key.scopes as ApiScope[],
    user: { id: u.id, name: u.name, email: u.email, username: u.username, timeZone: u.timeZone, locale: u.locale, weekStart: u.weekStart, timeFormat: u.timeFormat },
  };
}

/**
 * Authenticates an `/api/v1` request: `Authorization: Bearer oc_live_...` with `scope`. Returns
 * the caller, or the error response to send (401, 403 without the scope, 429 over the limit).
 */
export async function authenticate(request: Request, scope: ApiScope | null, db: Database = getDb(), now = Date.now()): Promise<ApiCaller | Response> {
  const key = bearerKey(request.headers.get("authorization"));
  const challenge = { "WWW-Authenticate": 'Bearer realm="opencalendar"' };
  if (!key) return fail(request, "unauthorized", "An API key is required (Authorization: Bearer oc_live_...).", { headers: challenge });
  const caller = await findCaller(db, key, now);
  if (!caller) return fail(request, "unauthorized", "This API key is not valid, or it was revoked or has expired.", { headers: challenge });
  const rate = takeApiRate(caller.keyId, now);
  if (!rate.ok) return fail(request, "rate_limited", "Too many requests for this key. Try again shortly.", { headers: { ...rateHeaders(rate), "Retry-After": String(rate.resetSeconds) } });
  if (scope && !caller.scopes.includes(scope)) return fail(request, "forbidden", `This key lacks the ${scope} scope.`, { headers: rateHeaders(rate) });
  return { ...caller, rate };
}
