import { and, asc, desc, eq, gte, ilike, like, lt, or, type SQL, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { auditEvent, user } from "@/db/schema";
import { type AuditFilter, dayBounds, decodeCursor, encodeCursor } from "../filters";
import { actorLabel } from "./record";

/**
 * The audit log's read model (ADM-010, ADR-0017): newest first, a page at a time by keyset on
 * (at, id), so new events never shift the pages already read. Admins only (`loadAuditLog`).
 */

export const AUDIT_PAGE_SIZE = 50;

export type AuditEventView = {
  id: string;
  at: Date;
  action: string;
  actorId: string | null;
  actorLabel: string | null;
  impersonatorId: string | null;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  ip: string | null;
  userAgent: string | null;
  data: Record<string, unknown>;
};

export type AuditPage = { events: AuditEventView[]; next: string | null };

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

// The row's time as UTC text with microseconds: a JS Date keeps milliseconds only, which would
// skip or repeat rows at a page edge.
const exactAt = sql<string>`to_char(${auditEvent.at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function conditions(filter: AuditFilter, timeZone: string): SQL | undefined {
  const { fromAt, toAt } = dayBounds(filter, timeZone);
  const cursor = decodeCursor(filter.cursor);
  const text = filter.q ? `%${escapeLike(filter.q)}%` : null;
  return and(
    filter.action ? eq(auditEvent.action, filter.action) : undefined,
    filter.category ? like(auditEvent.action, `${filter.category}.%`) : undefined,
    filter.actor ? eq(auditEvent.actorId, filter.actor) : undefined,
    filter.targetType ? eq(auditEvent.targetType, filter.targetType) : undefined,
    filter.targetId ? eq(auditEvent.targetId, filter.targetId) : undefined,
    fromAt ? gte(auditEvent.at, fromAt) : undefined,
    toAt ? lt(auditEvent.at, toAt) : undefined,
    text ? or(ilike(auditEvent.actorLabel, text), ilike(auditEvent.targetLabel, text)) : undefined,
    cursor ? sql`(${auditEvent.at}, ${auditEvent.id}) < (${cursor.at}::timestamptz, ${cursor.id})` : undefined,
  );
}

/** One page of events matching `filter`; `next` is the cursor of the page after, if any. */
export async function listAuditEvents(db: Database, filter: AuditFilter, timeZone: string, limit = AUDIT_PAGE_SIZE): Promise<AuditPage> {
  const rows = await db
    .select({
      id: auditEvent.id,
      at: auditEvent.at,
      exactAt,
      action: auditEvent.action,
      actorId: auditEvent.actorId,
      actorLabel: auditEvent.actorLabel,
      impersonatorId: auditEvent.impersonatorId,
      targetType: auditEvent.targetType,
      targetId: auditEvent.targetId,
      targetLabel: auditEvent.targetLabel,
      ip: auditEvent.ip,
      userAgent: auditEvent.userAgent,
      data: auditEvent.data,
    })
    .from(auditEvent)
    .where(conditions(filter, timeZone))
    .orderBy(desc(auditEvent.at), desc(auditEvent.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    events: page.map(({ exactAt: _, ...event }) => event),
    next: rows.length > limit && last ? encodeCursor({ at: last.exactAt, id: last.id }) : null,
  };
}

export type AuditViewer = { id: string; role?: string | null };

/** The admin-only entry point: the viewer's role is checked here as well as on the page. */
export async function loadAuditLog(
  db: Database,
  viewer: AuditViewer,
  filter: AuditFilter,
  timeZone: string,
  limit = AUDIT_PAGE_SIZE,
): Promise<({ ok: true } & AuditPage) | { ok: false; reason: "FORBIDDEN" }> {
  if (viewer.role !== "admin") return { ok: false, reason: "FORBIDDEN" };
  return { ok: true, ...(await listAuditEvents(db, filter, timeZone, limit)) };
}

/** The accounts the Person filter offers, by name. */
export async function auditPeople(db: Database): Promise<{ id: string; label: string }[]> {
  const rows = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).orderBy(asc(user.name), asc(user.id));
  return rows.map((r) => ({ id: r.id, label: actorLabel(r) }));
}
