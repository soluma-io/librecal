import type { Locale } from "@/lib/i18n/config";
import type { RoutingAnswers, RoutingField, RoutingAction, RoutingTraceStep } from "@/db/schema/routing";
import { routedTo, sayIn, type Titles } from "../overview";

/** CSV export of routing-form responses (RTE-005), RFC 4180 with spreadsheet formula neutralization. */

export type CsvResponse = {
  id: string;
  createdAt: Date;
  answers: RoutingAnswers;
  trace: RoutingTraceStep[];
  matchedRuleId: string | null;
  action: RoutingAction;
};

/**
 * Cells starting with = + - @ (or tab/CR) are executed as formulas by spreadsheets, which lets a
 * public submitter attack whoever opens the export. A leading quote makes them plain text.
 */
export function csvCell(value: string | number): string {
  const raw = String(value);
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const answerCell = (value: RoutingAnswers[string] | undefined): string | number =>
  value === undefined ? "" : Array.isArray(value) ? value.join("; ") : value;

/**
 * One line per response. `target` says where it went as the Responses tab does (an event type by its
 * title from `titles`, else "Deleted event type" in `locale`); `target_id` holds the event type's id.
 */
export function responsesCsv(fields: readonly RoutingField[], rows: readonly CsvResponse[], titles: Titles = {}, locale: Locale = "en"): string {
  const say = sayIn(locale);
  const header = ["submitted_at", ...fields.map((f) => f.key), "matched_rule", "trace", "target", "target_id"];
  const lines = rows.map((r) =>
    [
      r.createdAt.toISOString(),
      ...fields.map((f) => answerCell(r.answers[f.key])),
      r.matchedRuleId ?? "fallback",
      r.trace.map((s) => `${s.ruleId}:${s.matched ? "match" : "no"}`).join(" "),
      routedTo(r.action, titles, say),
      r.action.kind === "event_type" ? r.action.eventTypeId : "",
    ]
      .map(csvCell)
      .join(","),
  );
  return `${[header.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`;
}
