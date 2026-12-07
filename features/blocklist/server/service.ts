import { and, count, desc, eq, ilike, inArray, isNull, or, type SQL } from "drizzle-orm";
import type { Database, DbOrTx } from "@/db/client";
import { blocklistEntry, type BlocklistEntryRow, user } from "@/db/schema";
import { actorLabel, recordAudit } from "@/features/audit/server/record";
import { newId } from "@/lib/ids";
import { type BlocklistKind, normalizeEntry } from "../matcher";

/**
 * The server-wide blocklist (ADM-015): admins list, add and remove entries; each change is in the
 * audit log, written in the same transaction. The booking-time lookup is in `check.ts`.
 */

export const BLOCKLIST_PAGE_SIZE = 200;
/** At most this many values in one save (a paste of several lines). */
export const MAX_ENTRIES_PER_ADD = 100;

export type BlocklistRow = Pick<BlocklistEntryRow, "id" | "kind" | "value" | "reason" | "createdAt"> & {
  addedBy: { name: string; email: string } | null;
};

/** Who made the change and from where; `now` is the time it is recorded at. */
export type BlocklistMeta = { ip?: string | null; userAgent?: string | null; now: number };

export type AddResult =
  | { ok: true; added: BlocklistEntryRow[] }
  | { ok: false; reason: "FORBIDDEN" | "EMPTY" }
  | { ok: false; reason: "INVALID" | "DUPLICATE"; values: string[] };

export type RemoveResult = { ok: true } | { ok: false; reason: "FORBIDDEN" | "NOT_FOUND" };

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

function searchWhere(query: string | undefined): SQL | undefined {
  const q = query?.trim();
  if (!q) return undefined;
  const pattern = `%${escapeLike(q)}%`;
  return or(ilike(blocklistEntry.value, pattern), ilike(blocklistEntry.reason, pattern));
}

/** Entries newest first, with who added each; `query` searches the value and the reason. Admin pages only. */
export async function listBlocklist(db: Database, filter: { query?: string }): Promise<{ rows: BlocklistRow[]; total: number }> {
  const where = searchWhere(filter.query);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: blocklistEntry.id,
        kind: blocklistEntry.kind,
        value: blocklistEntry.value,
        reason: blocklistEntry.reason,
        createdAt: blocklistEntry.createdAt,
        addedByName: user.name,
        addedByEmail: user.email,
      })
      .from(blocklistEntry)
      .leftJoin(user, eq(user.id, blocklistEntry.createdBy))
      .where(where)
      .orderBy(desc(blocklistEntry.createdAt), blocklistEntry.value)
      .limit(BLOCKLIST_PAGE_SIZE),
    db.select({ total: count() }).from(blocklistEntry).where(where),
  ]);
  return {
    rows: rows.map(({ addedByName, addedByEmail, ...row }) => ({
      ...row,
      addedBy: addedByName !== null && addedByEmail !== null ? { name: addedByName, email: addedByEmail } : null,
    })),
    total,
  };
}

/** The acting admin, re-read: a member, a disabled admin or a deleted account gets null. */
async function activeAdmin(db: DbOrTx, actorId: string) {
  const [admin] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(and(eq(user.id, actorId), eq(user.role, "admin"), isNull(user.disabledAt)));
  return admin ?? null;
}

/**
 * Adds one or more values of one kind with an optional reason. All or nothing: an invalid value or
 * one already listed refuses the whole save and names them; repeats within the batch count once.
 */
export async function addBlocklistEntries(
  db: Database,
  actorId: string,
  input: { kind: BlocklistKind; values: readonly string[]; reason: string | null | undefined },
  meta: BlocklistMeta,
): Promise<AddResult> {
  const admin = await activeAdmin(db, actorId);
  if (!admin) return { ok: false, reason: "FORBIDDEN" };
  const normalized = input.values.map((raw) => ({ raw: raw.trim(), result: normalizeEntry(input.kind, raw) }));
  const invalid = normalized.filter((n) => !n.result.ok).map((n) => n.raw);
  if (invalid.length) return { ok: false, reason: "INVALID", values: invalid };
  const values = [...new Set(normalized.flatMap((n) => (n.result.ok ? [n.result.value] : [])))];
  if (!values.length) return { ok: false, reason: "EMPTY" };
  const reason = input.reason?.trim() || null;
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ value: blocklistEntry.value })
      .from(blocklistEntry)
      .where(and(eq(blocklistEntry.kind, input.kind), inArray(blocklistEntry.value, values)));
    if (existing.length) return { ok: false as const, reason: "DUPLICATE" as const, values: existing.map((e) => e.value).toSorted() };
    const added = await tx
      .insert(blocklistEntry)
      .values(values.map((value) => ({ id: newId(), kind: input.kind, value, reason, createdBy: admin.id, createdAt: new Date(meta.now) })))
      .onConflictDoNothing()
      .returning();
    // A concurrent save took some of them between the check and the insert.
    if (added.length !== values.length) throw new BlocklistRace();
    for (const row of added) {
      await recordAudit(tx, {
        action: "blocklist.added",
        actor: { id: admin.id, label: actorLabel(admin) },
        target: { type: "blocklist", id: row.id, label: row.value },
        data: { kind: row.kind, ...(reason && { reason }) },
        ip: meta.ip,
        userAgent: meta.userAgent,
        at: new Date(meta.now),
      });
    }
    return { ok: true as const, added };
  }).catch(async (error: unknown) => {
    if (!(error instanceof BlocklistRace)) throw error;
    const taken = await db.select({ value: blocklistEntry.value }).from(blocklistEntry).where(and(eq(blocklistEntry.kind, input.kind), inArray(blocklistEntry.value, values)));
    return { ok: false as const, reason: "DUPLICATE" as const, values: taken.map((e) => e.value).toSorted() };
  });
}

class BlocklistRace extends Error {}

/** Removes one entry; the audit event keeps what it was, since the row is gone. */
export async function removeBlocklistEntry(db: Database, actorId: string, entryId: string, meta: BlocklistMeta): Promise<RemoveResult> {
  const admin = await activeAdmin(db, actorId);
  if (!admin) return { ok: false, reason: "FORBIDDEN" };
  return db.transaction(async (tx) => {
    const [removed] = await tx.delete(blocklistEntry).where(eq(blocklistEntry.id, entryId)).returning();
    if (!removed) return { ok: false as const, reason: "NOT_FOUND" as const };
    await recordAudit(tx, {
      action: "blocklist.removed",
      actor: { id: admin.id, label: actorLabel(admin) },
      target: { type: "blocklist", id: removed.id, label: removed.value },
      data: { kind: removed.kind, value: removed.value, ...(removed.reason && { reason: removed.reason }) },
      ip: meta.ip,
      userAgent: meta.userAgent,
      at: new Date(meta.now),
    });
    return { ok: true as const };
  });
}
