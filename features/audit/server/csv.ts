import { toCsv } from "@/features/insights/server/csv";
import type { AuditEventView } from "./query";

/** The most events one download holds, newest first; narrow the filters for older ones. */
export const AUDIT_EXPORT_MAX = 10_000;

/**
 * The audit log as CSV (ADM-010): one row per event with its UTC time, every stored field and its
 * data as JSON. Cells that a spreadsheet would run as a formula are neutralized.
 */
export function auditCsv(events: readonly AuditEventView[]): string {
  const header = "at,action,actor_id,actor_label,impersonator_id,target_type,target_id,target_label,ip,user_agent,data\r\n";
  if (events.length === 0) return header;
  return toCsv(
    events.map((e) => ({
      at: e.at.toISOString(),
      action: e.action,
      actor_id: e.actorId,
      actor_label: e.actorLabel,
      impersonator_id: e.impersonatorId,
      target_type: e.targetType,
      target_id: e.targetId,
      target_label: e.targetLabel,
      ip: e.ip,
      user_agent: e.userAgent,
      data: JSON.stringify(e.data),
    })),
  );
}
