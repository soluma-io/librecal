import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { account, app, appUsage, user } from "@/db/schema";
import { getDb } from "@/db/client";
import { organizationCacheKey } from "@/db/tenant";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { tokenMatches } from "@/lib/ids";
import { actAsHeader } from "./act-as";
import { type ApiScope, bearerToken, parseAppToken } from "./keys";
import { fail } from "./respond";

/**
 * Who an `/api/v1` request comes from. Every request comes through an app an admin installed:
 * `Authorization: Bearer mp_app_<appId>_<secret>` names the app, `Meetpad-Act-As` the person it
 * acts for (their OIDC subject, or the email address of an account whose address is verified).
 * The request then runs as that person with the app's scopes and never with admin rights.
 * LibreCal's `LibreCal-Act-As` header (lib/api/act-as.ts) and secrets issued with the older
 * `lc_app_` prefix (lib/api/keys.ts) are still accepted.
 */

/** API-010: requests per app and person and minute (in this process; one web instance here). */
export const API_RATE_LIMIT = 120;
const WINDOW_MS = 60_000;
/** app_usage.last_used_at is written at most this often per app and person. */
export const USAGE_TOUCH_MS = 60_000;

export type ApiCaller = {
  appId: string;
  /** The app's name (`GET /api/v1/me` reports it as `key.name`). */
  keyName: string;
  scopes: ApiScope[];
  /**
   * Always true: the request came through an app. Checks that would let an admin through treat
   * the person as a member who manages the teams they manage (`requireTeam`'s actor).
   */
  viaApp: true;
  user: {
    id: string;
    name: string;
    email: string;
    username: string | null;
    role: "admin" | "user";
    timeZone: string;
    locale: string;
    weekStart: number;
    timeFormat: number;
  };
  rate: { limit: number; remaining: number; resetSeconds: number };
};

/** Why a request was turned away before it reached its route. */
export type ApiRefusal = "unauthorized" | "act_as_required" | "not_in_app_audience";

const buckets = new Map<string, { start: number; count: number }>();

export function takeApiRate(bucketKey: string, now = Date.now()): ApiCaller["rate"] & { ok: boolean } {
  let bucket = buckets.get(bucketKey);
  if (!bucket || now - bucket.start >= WINDOW_MS) {
    if (buckets.size > 10_000) buckets.clear();
    bucket = { start: now, count: 0 };
    buckets.set(bucketKey, bucket);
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

type Person = typeof user.$inferSelect;

/**
 * The one account `actAs` names: the OIDC account with that subject, or (for an address) the
 * account with that verified email address. Null when none does, or more than one, so a caller
 * cannot tell an unknown person from an ambiguous one.
 */
async function resolvePerson(db: Database, actAs: string): Promise<Person | null> {
  if (actAs.length > 320) return null;
  const bySub = await db
    .select({ user })
    .from(account)
    .innerJoin(user, eq(user.id, account.userId))
    .where(and(eq(account.providerId, OIDC_PROVIDER_ID), eq(account.accountId, actAs)));
  const found = new Map(bySub.map((r) => [r.user.id, r.user]));
  if (actAs.includes("@")) {
    const byEmail = await db
      .select()
      .from(user)
      .where(and(eq(sql`lower(${user.email})`, actAs.toLowerCase()), eq(user.emailVerified, true)));
    for (const u of byEmail) found.set(u.id, u);
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

/** Writes when the app last acted for the person, unless the stored time is under a minute old. */
async function touchUsage(db: Database, appId: string, userId: string, now: number): Promise<void> {
  const at = new Date(now);
  await db
    .insert(appUsage)
    .values({ appId, userId, lastUsedAt: at })
    .onConflictDoUpdate({
      target: [appUsage.appId, appUsage.userId],
      set: { lastUsedAt: at },
      setWhere: sql`${appUsage.lastUsedAt} < ${new Date(now - USAGE_TOUCH_MS)}`,
    });
}

/**
 * The app behind `token` and the person `actAs` names, or why not: an unknown, revoked or
 * rotated secret is `unauthorized`; a missing person `act_as_required`; an unknown, ambiguous or
 * disabled one `not_in_app_audience`.
 */
export async function findCaller(db: Database, token: string, actAs: string | null | undefined, now: number): Promise<Omit<ApiCaller, "rate"> | ApiRefusal> {
  const parsed = parseAppToken(token);
  if (!parsed) return "unauthorized";
  const [row] = await db.select().from(app).where(eq(app.id, parsed.appId));
  if (!row || row.revokedAt || !tokenMatches(parsed.secret, row.secretHash)) return "unauthorized";
  const name = actAs?.trim();
  if (!name) return "act_as_required";
  const person = await resolvePerson(db, name);
  if (!person || person.disabledAt) return "not_in_app_audience";
  await touchUsage(db, row.id, person.id, now);
  const u = person;
  return {
    appId: row.id,
    keyName: row.name,
    scopes: row.scopes as ApiScope[],
    viaApp: true,
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      username: u.username,
      role: u.role,
      timeZone: u.timeZone,
      locale: u.locale,
      weekStart: u.weekStart,
      timeFormat: u.timeFormat,
    },
  };
}

/** The envelope's error with a stable `reason` next to its code. */
async function refuse(request: Request, refusal: Exclude<ApiRefusal, "unauthorized">): Promise<Response> {
  const response =
    refusal === "act_as_required"
      ? fail(request, "validation_failed", "Name the person this request acts for in the Meetpad-Act-As header.")
      : fail(request, "forbidden", "This app cannot act for that person.");
  const body = (await response.json()) as { error: Record<string, unknown> };
  return Response.json({ ...body, error: { ...body.error, reason: refusal } }, { status: response.status, headers: response.headers });
}

/**
 * Authenticates an `/api/v1` request with `scope`. Returns the caller, or the error response to
 * send: 401 (no, unknown, revoked or rotated secret), 400 `act_as_required`, 403
 * `not_in_app_audience`, 429 over the limit, 403 without the scope.
 */
export async function authenticate(request: Request, scope: ApiScope | null, db: Database = getDb(), now = Date.now()): Promise<ApiCaller | Response> {
  const token = bearerToken(request.headers.get("authorization"));
  const challenge = { "WWW-Authenticate": 'Bearer realm="meetpad"' };
  if (!token) return fail(request, "unauthorized", "An app secret is required (Authorization: Bearer mp_app_...).", { headers: challenge });
  const caller = await findCaller(db, token, actAsHeader(request.headers), now);
  if (caller === "unauthorized") return fail(request, "unauthorized", "This app secret is not valid, or the app was revoked or its secret rotated.", { headers: challenge });
  if (typeof caller === "string") return refuse(request, caller);
  const rate = takeApiRate(await organizationCacheKey(`${caller.appId}:${caller.user.id}`), now);
  if (!rate.ok) return fail(request, "rate_limited", "Too many requests for this app and person. Try again shortly.", { headers: { ...rateHeaders(rate), "Retry-After": String(rate.resetSeconds) } });
  if (scope && !caller.scopes.includes(scope)) return fail(request, "forbidden", `This app lacks the ${scope} scope.`, { headers: rateHeaders(rate) });
  return { ...caller, rate };
}
