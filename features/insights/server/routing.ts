import { type SQL, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import type { RoutingRule } from "@/db/schema/routing";
import { actionLabel, sayIn } from "@/features/routing-forms/overview";
import type { Locale } from "@/lib/i18n/config";
import { requestLocale } from "@/lib/i18n/request";
import { translator } from "@/lib/i18n/translator";
import type { QueryRange } from "./queries";
import type { InsightsScope } from "./scope";

/**
 * Routing insights (RTE-008): live SQL aggregates over `routing_form_response` and the bookings that
 * carry them (ADR-0012). Responses created in `[range.start, range.end)` on the forms in scope count.
 */

export type FunnelRow = {
  formId: string;
  formName: string;
  submissions: number;
  routedToEvent: number;
  booked: number;
  fallbackHit: number;
  hostFallback: number;
};

const at = (ms: number) => sql`to_timestamp(${ms / 1000})`;

/** A booking in any status but cancelled outright (a reschedule is a move, the `cancelledOutright` rule of queries.ts). */
const carriesBooking = sql`EXISTS (
  SELECT 1 FROM booking b
  WHERE b.routing_form_response_id = r.id AND NOT (b.status = 'cancelled' AND NOT b.rescheduled))`;

/** Responses (alias `r`) and their forms (alias `f`) in scope and range. `memberId` does not apply to forms. */
function responseFilter(scope: InsightsScope, range: QueryRange, formId: string | null): SQL {
  const owner = scope.kind === "self" ? sql`f.owner_user_id = ${scope.userId} AND f.team_id IS NULL` : sql`f.team_id = ${scope.teamId}`;
  return sql`${owner} AND r.created_at >= ${at(range.start)} AND r.created_at < ${at(range.end)}${formId ? sql` AND f.id = ${formId}` : sql``}`;
}

const figures = sql`
  count(*)::int AS "submissions",
  (count(*) FILTER (WHERE r.action->>'kind' = 'event_type'))::int AS "routedToEvent",
  (count(*) FILTER (WHERE ${carriesBooking}))::int AS "booked",
  (count(*) FILTER (WHERE r.matched_rule_id IS NULL))::int AS "fallbackHit",
  (count(*) FILTER (WHERE r.used_host_fallback))::int AS "hostFallback"`;

type Figures = Omit<FunnelRow, "formId" | "formName">;
const toFigures = (r: Figures): Figures => ({
  submissions: Number(r.submissions),
  routedToEvent: Number(r.routedToEvent),
  booked: Number(r.booked),
  fallbackHit: Number(r.fallbackHit),
  hostFallback: Number(r.hostFallback),
});

/** Per form: submissions, how many were routed to an event type, booked, hit the fallback route, or the host fallback. */
export async function routingFunnel(db: Database, scope: InsightsScope, range: QueryRange, formId: string | null): Promise<FunnelRow[]> {
  const result = await db.execute<FunnelRow>(sql`
    SELECT f.id AS "formId", f.name AS "formName", ${figures}
    FROM routing_form_response r JOIN routing_form f ON f.id = r.form_id
    WHERE ${responseFilter(scope, range, formId)}
    GROUP BY f.id, f.name
    ORDER BY 3 DESC, f.name, f.id`);
  return result.rows.map((r) => ({ formId: r.formId, formName: r.formName, ...toFigures(r) }));
}

/** The language of the route labels: the request's, English outside a request (jobs, tests). */
async function labelLocale(): Promise<Locale> {
  try {
    return await requestLocale();
  } catch {
    return "en";
  }
}

/** The same figures per route (`matched_rule_id`); the fallback route has `ruleId` null. Labels are in `locale`, default the request's. */
export async function routingByRoute(
  db: Database,
  scope: InsightsScope,
  range: QueryRange,
  formId: string | null,
  locale?: Locale,
): Promise<(Omit<FunnelRow, "formName"> & { ruleId: string | null; label: string })[]> {
  const result = await db.execute<Figures & { formId: string; ruleId: string | null; rules: RoutingRule[]; eventTitles: Record<string, string> }>(sql`
    SELECT f.id AS "formId", r.matched_rule_id AS "ruleId", f.rules AS "rules", ${figures},
      COALESCE((SELECT jsonb_object_agg(et.id, et.title) FROM event_type et
        WHERE et.id IN (SELECT x->'action'->>'eventTypeId' FROM jsonb_array_elements(f.rules) x)), '{}'::jsonb) AS "eventTitles"
    FROM routing_form_response r JOIN routing_form f ON f.id = r.form_id
    WHERE ${responseFilter(scope, range, formId)}
    GROUP BY f.id, f.rules, r.matched_rule_id
    ORDER BY f.id, "submissions" DESC, r.matched_rule_id`);
  const language = locale ?? (await labelLocale());
  const t = translator(language, "routingForms");
  const say = sayIn(language);
  return result.rows.map((r) => {
    const found = r.ruleId === null ? null : r.rules.find((x) => x.id === r.ruleId);
    const label = r.ruleId === null ? t("responses.fallback") : found ? actionLabel(found.action, r.eventTitles, say) : t("responses.deletedRule");
    return { formId: r.formId, ruleId: r.ruleId, label, ...toFigures(r) };
  });
}

/** Per host the routed responses (their `routed_hosts` names the host) and the bookings the host organizes from them. */
export async function routingByHost(
  db: Database,
  scope: InsightsScope,
  range: QueryRange,
  formId: string | null,
): Promise<{ userId: string; name: string; routed: number; booked: number }[]> {
  const result = await db.execute<{ userId: string; name: string; routed: number; booked: number }>(sql`
    SELECT u.id AS "userId", u.name AS "name", count(*)::int AS "routed",
      COALESCE(sum((SELECT count(*) FROM booking b
        WHERE b.routing_form_response_id = r.id AND b.organizer_id = u.id AND NOT (b.status = 'cancelled' AND NOT b.rescheduled))), 0)::int AS "booked"
    FROM routing_form_response r
    JOIN routing_form f ON f.id = r.form_id
    CROSS JOIN LATERAL (SELECT DISTINCT h->>'userId' AS user_id FROM jsonb_array_elements(COALESCE(r.routed_hosts, '[]'::jsonb)) h) rh
    JOIN "user" u ON u.id = rh.user_id
    WHERE ${responseFilter(scope, range, formId)}
    GROUP BY u.id, u.name
    ORDER BY 3 DESC, u.name, u.id`);
  return result.rows.map((r) => ({ userId: r.userId, name: r.name, routed: Number(r.routed), booked: Number(r.booked) }));
}
