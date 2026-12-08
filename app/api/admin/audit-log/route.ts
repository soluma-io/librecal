import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { user } from "@/db/schema";
import { parseAuditFilter } from "@/features/audit/filters";
import { AUDIT_EXPORT_MAX, auditCsv } from "@/features/audit/server/csv";
import { loadAuditLog } from "@/features/audit/server/query";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * CSV download of the audit log (ADM-010) with the viewer's filters (the same query values as
 * Administration > Security), newest first, at most AUDIT_EXPORT_MAX events. Admins only.
 */
export async function GET(request: Request) {
  const viewer = await requireUser();
  const db = getDb();
  const { cursor: _, ...filter } = parseAuditFilter(Object.fromEntries(new URL(request.url).searchParams));
  const [row] = await db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, viewer.id));
  const page = await loadAuditLog(db, viewer, filter, row?.timeZone ?? "UTC", AUDIT_EXPORT_MAX);
  if (!page.ok) return new Response("Forbidden", { status: 403 });
  return new Response(auditCsv(page.events), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="audit-log.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
