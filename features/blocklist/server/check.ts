import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { auditEvent, blocklistEntry } from "@/db/schema";
import { recordAuditSafely } from "@/features/audit/server/record";
import { type BlocklistMatchable, domainCandidates, matchBlocklist } from "../matcher";

/**
 * The booking-time check (ADM-015). Every path that puts a person on a booking asks
 * `findBlockedEmail` with the booker and the guests; a hit refuses the booking with a message that
 * does not name the blocklist, and `recordBlocked` notes it in the audit log.
 */

export type BlockedRole = "booker" | "guest";
export type BlockMatch = { entry: BlocklistMatchable; email: string; role: BlockedRole };

/** One audit event per entry and address in this window, so a spammer can't flood the log. */
export const BLOCKED_AUDIT_WINDOW_MS = 60 * 60_000;

/** The first person (in the order given, so the booker before the guests) an entry blocks, or null. */
export async function findBlockedEmail(db: DbOrTx, people: readonly { email: string; role: BlockedRole }[]): Promise<BlockMatch | null> {
  const emails = [...new Set(people.map((p) => p.email.trim().toLowerCase()))];
  if (!emails.length) return null;
  const domains = [...new Set(emails.flatMap(domainCandidates))];
  const entries = await db
    .select({ id: blocklistEntry.id, kind: blocklistEntry.kind, value: blocklistEntry.value })
    .from(blocklistEntry)
    .where(
      or(
        and(eq(blocklistEntry.kind, "email"), inArray(blocklistEntry.value, emails)),
        domains.length ? and(eq(blocklistEntry.kind, "domain"), inArray(blocklistEntry.value, domains)) : undefined,
      ),
    );
  if (!entries.length) return null;
  for (const person of people) {
    const email = person.email.trim().toLowerCase();
    const entry = matchBlocklist(entries, email);
    if (entry) return { entry, email, role: person.role };
  }
  return null;
}

/**
 * Notes a refused booking as `booking.blocked` (no actor: the booker is anonymous). Skipped when the
 * same entry already refused the same address within the hour. Never throws: the refusal stands.
 */
export async function recordBlocked(
  db: DbOrTx,
  match: BlockMatch,
  context: { now: number; eventTypeId?: string | null; bookingId?: string | null },
): Promise<void> {
  const since = new Date(context.now - BLOCKED_AUDIT_WINDOW_MS);
  const [recent] = await db
    .select({ id: auditEvent.id })
    .from(auditEvent)
    .where(
      and(
        eq(auditEvent.action, "booking.blocked"),
        gt(auditEvent.at, since),
        eq(auditEvent.targetId, match.entry.id),
        eq(sql`${auditEvent.data}->>'email'`, match.email),
      ),
    )
    .limit(1);
  if (recent) return;
  await recordAuditSafely(db, {
    action: "booking.blocked",
    actor: null,
    target: { type: "blocklist", id: match.entry.id, label: match.entry.value },
    data: {
      email: match.email,
      role: match.role,
      ...(context.eventTypeId && { eventTypeId: context.eventTypeId }),
      ...(context.bookingId && { bookingId: context.bookingId }),
    },
    at: new Date(context.now),
  });
}
