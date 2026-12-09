import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getOwnerDb } from "@/db/client";
import { getEnv } from "@/lib/env";
import { renderMetrics, slotLatency } from "@/lib/metrics";

export const dynamic = "force-dynamic";

const rows = <T,>(result: { rows: unknown[] }) => result.rows as T[];

function authorized(request: Request, token: string): boolean {
  const given = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Prometheus metrics (NFR-010). Disabled unless METRICS_TOKEN is set; requires the bearer token. */
export async function GET(request: Request) {
  const token = getEnv().METRICS_TOKEN;
  if (!token) return new Response("Not found", { status: 404 });
  if (!authorized(request, token)) return new Response("Unauthorized", { status: 401 });

  // Counts across every organization: the owner's connection, which row-level security does not limit.
  const db = getOwnerDb();
  const [bookings, queues, syncErrors, invalid] = await Promise.all([
    db.execute(sql`SELECT status::text AS status, count(*)::int AS n FROM booking GROUP BY status`),
    db.execute(sql`SELECT name, state::text AS state, count(*)::int AS n FROM pgboss.job WHERE state IN ('created','retry','active','failed') GROUP BY name, state`),
    db.execute(sql`SELECT count(*)::int AS n FROM booking_reference WHERE status = 'failed'`),
    db.execute(sql`SELECT count(*)::int AS n FROM credential WHERE invalid_at IS NOT NULL`),
  ]);
  const body = renderMetrics({
    bookings: rows<{ status: string; n: number }>(bookings),
    queues: rows<{ name: string; state: string; n: number }>(queues),
    syncErrors: rows<{ n: number }>(syncErrors)[0]?.n ?? 0,
    invalidCredentials: rows<{ n: number }>(invalid)[0]?.n ?? 0,
    slotLatency: slotLatency(),
  });
  return new Response(body, { headers: { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" } });
}
