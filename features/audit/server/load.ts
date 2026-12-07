import "server-only";
import type { Database } from "@/db/client";
import { viewerPrefs } from "@/features/apps/components/viewer-time";
import { type AuditFilter, parseAuditFilter } from "../filters";
import { type AuditEventView, auditPeople, loadAuditLog } from "./query";

export type AuditLogRow = AuditEventView & { when: string };

/** What the audit log view draws: one page of events with their times written for the viewer. */
export type AuditLogViewData = {
  filter: AuditFilter;
  rows: AuditLogRow[];
  next: string | null;
  people: { id: string; label: string }[];
  /** The viewer's time zone, the date filters' zone. */
  timeZone: string;
  weekStart: number;
};

type Params = Record<string, string | string[] | undefined>;

/**
 * The audit log view's loader (ADM-010): reads the filters from the address, then the page of
 * events for an admin (null for anyone else). The route only authenticates and renders.
 */
export async function loadAuditLogView(db: Database, viewer: { id: string; role?: string | null; weekStart?: number | null }, params: Params): Promise<AuditLogViewData | null> {
  const filter = parseAuditFilter(params);
  const prefs = await viewerPrefs(db, viewer.id);
  const [page, people] = await Promise.all([loadAuditLog(db, viewer, filter, prefs.timeZone), auditPeople(db)]);
  if (!page.ok) return null;
  const format = new Intl.DateTimeFormat(prefs.locale, { dateStyle: "medium", timeStyle: "medium", timeZone: prefs.timeZone, hour12: prefs.hour12 });
  return {
    filter,
    rows: page.events.map((e) => ({ ...e, when: format.format(e.at) })),
    next: page.next,
    people,
    timeZone: prefs.timeZone,
    weekStart: viewer.weekStart ?? 1,
  };
}
