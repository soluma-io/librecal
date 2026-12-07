import { and, asc, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database, DbOrTx } from "@/db/client";
import { membership, outOfOffice, type OutOfOfficeRow, user } from "@/db/schema";
import { invalidateHostDisplayCache } from "@/features/bookings/server/host-data";
import { emitOooCreated } from "@/features/webhooks/server/emit-ooo";
import { newId } from "@/lib/ids";
import { enqueue } from "@/lib/jobs/enqueue";
import { errorSummary, logger } from "@/lib/logger";
import { addDays, parseDate, wallToUtc } from "@/lib/availability/tz";
import type { Interval } from "@/lib/availability/types";
import type { OooForm } from "../schemas";

/**
 * Out of office (AVL-009). Entries are stored as instants, computed from the local dates in the
 * subject's profile time zone when they are saved (ADR-0010). The loader turns them into the
 * engine's `ooo` intervals, so personal, collective and round-robin targets all honour them.
 */

export type OooErrorCode = "NOT_FOUND" | "FORBIDDEN" | "OVERLAPS" | "BAD_FORWARD";

export class OooError extends Error {
  constructor(public readonly code: OooErrorCode) {
    super(code);
    this.name = "OooError";
  }
}

export type OutOfOfficeView = OutOfOfficeRow & { forwardToName: string | null; createdByName: string | null };

/** Teams both people belong to, with whether the first one manages each. */
async function sharedTeams(db: DbOrTx, actorId: string, subjectId: string) {
  const mine = await db.select({ teamId: membership.teamId, isManager: membership.isManager }).from(membership).where(eq(membership.userId, actorId));
  if (!mine.length) return [];
  const theirs = await db
    .select({ teamId: membership.teamId })
    .from(membership)
    .where(and(eq(membership.userId, subjectId), inArray(membership.teamId, mine.map((m) => m.teamId))));
  const shared = new Set(theirs.map((t) => t.teamId));
  return mine.filter((m) => shared.has(m.teamId));
}

/**
 * Yourself, or a member of a team you manage. Being a server admin gives no say over someone
 * else's out of office. Strangers get NOT_FOUND, fellow team members FORBIDDEN.
 */
async function requireManage(db: DbOrTx, actorId: string, subjectId: string): Promise<void> {
  if (actorId === subjectId) return;
  const shared = await sharedTeams(db, actorId, subjectId);
  if (!shared.length) throw new OooError("NOT_FOUND");
  if (!shared.some((m) => m.isManager)) throw new OooError("FORBIDDEN");
}

async function subjectZone(db: DbOrTx, subjectId: string): Promise<string> {
  const [row] = await db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, subjectId));
  if (!row) throw new OooError("NOT_FOUND");
  return row.timeZone;
}

/** `[startDate 00:00, endDate+1 00:00)` in the subject's time zone. */
function toInterval(input: OooForm, timeZone: string): Interval {
  return {
    start: wallToUtc(parseDate(input.startDate), 0, timeZone),
    end: wallToUtc(addDays(parseDate(input.endDate), 1), 0, timeZone),
  };
}

async function requireForwardTarget(db: DbOrTx, subjectId: string, targetId: string | null): Promise<void> {
  if (targetId === null) return;
  if (targetId === subjectId) throw new OooError("BAD_FORWARD");
  if (!(await sharedTeams(db, subjectId, targetId)).length) throw new OooError("BAD_FORWARD");
}

async function requireNoOverlap(db: DbOrTx, subjectId: string, span: Interval, exceptId?: string): Promise<void> {
  const clash = await db
    .select({ id: outOfOffice.id })
    .from(outOfOffice)
    .where(
      and(
        eq(outOfOffice.userId, subjectId),
        lt(outOfOffice.startAt, new Date(span.end)),
        gt(outOfOffice.endAt, new Date(span.start)),
        ...(exceptId ? [ne(outOfOffice.id, exceptId)] : []),
      ),
    );
  if (clash.length) throw new OooError("OVERLAPS");
}

/** Entries that have not ended yet, soonest first. */
export async function listOoo(db: Database, actorId: string, subjectId: string, now: number): Promise<OutOfOfficeView[]> {
  await requireManage(db, actorId, subjectId);
  const forward = alias(user, "forward_user");
  const creator = alias(user, "creator_user");
  const rows = await db
    .select({ entry: outOfOffice, forwardToName: forward.name, createdByName: creator.name })
    .from(outOfOffice)
    .leftJoin(forward, eq(forward.id, outOfOffice.forwardToUserId))
    .leftJoin(creator, eq(creator.id, outOfOffice.createdById))
    .where(and(eq(outOfOffice.userId, subjectId), gt(outOfOffice.endAt, new Date(now))))
    .orderBy(asc(outOfOffice.startAt));
  return rows.map((r) => ({ ...r.entry, forwardToName: r.forwardToName, createdByName: r.createdByName }));
}

export type CreateOooDeps = { enqueueDelivery?: (deliveryId: string) => Promise<void> };

const enqueueDeliveryJob = async (deliveryId: string): Promise<void> => {
  await enqueue("webhookDeliver", { deliveryId });
};

export async function createOoo(db: Database, actorId: string, subjectId: string, input: OooForm, deps: CreateOooDeps = {}): Promise<string> {
  await requireManage(db, actorId, subjectId);
  const span = toInterval(input, await subjectZone(db, subjectId));
  await requireForwardTarget(db, subjectId, input.forwardToUserId);
  const id = newId();
  await db.transaction(async (tx) => {
    await requireNoOverlap(tx, subjectId, span);
    await tx.insert(outOfOffice).values({
      id,
      userId: subjectId,
      startAt: new Date(span.start),
      endAt: new Date(span.end),
      reason: input.reason,
      notes: input.notes,
      forwardToUserId: input.forwardToUserId,
      createdById: actorId === subjectId ? null : actorId,
    });
  });
  invalidateHostDisplayCache();
  // API-014: OOO_CREATED webhooks. A failing subscriber setup must never fail the entry itself.
  await emitOooCreated({ db, enqueue: deps.enqueueDelivery ?? enqueueDeliveryJob }, id).catch((error) =>
    logger.error("webhook.ooo_created_failed", { oooId: id, ...errorSummary(error) }),
  );
  return id;
}

async function findEntry(db: DbOrTx, actorId: string, id: string): Promise<OutOfOfficeRow> {
  const [row] = await db.select().from(outOfOffice).where(eq(outOfOffice.id, id));
  if (!row) throw new OooError("NOT_FOUND");
  await requireManage(db, actorId, row.userId);
  return row;
}

export async function updateOoo(db: Database, actorId: string, id: string, input: OooForm): Promise<void> {
  const row = await findEntry(db, actorId, id);
  const span = toInterval(input, await subjectZone(db, row.userId));
  await requireForwardTarget(db, row.userId, input.forwardToUserId);
  await db.transaction(async (tx) => {
    await requireNoOverlap(tx, row.userId, span, id);
    await tx
      .update(outOfOffice)
      .set({ startAt: new Date(span.start), endAt: new Date(span.end), reason: input.reason, notes: input.notes, forwardToUserId: input.forwardToUserId })
      .where(eq(outOfOffice.id, id));
  });
  invalidateHostDisplayCache();
}

export async function deleteOoo(db: Database, actorId: string, id: string): Promise<void> {
  await findEntry(db, actorId, id);
  await db.delete(outOfOffice).where(eq(outOfOffice.id, id));
  invalidateHostDisplayCache();
}

/** The user's OOO entries overlapping `window`, as engine intervals. */
export async function oooIntervals(db: DbOrTx, userId: string, window: Interval): Promise<Interval[]> {
  const rows = await db
    .select({ start: outOfOffice.startAt, end: outOfOffice.endAt })
    .from(outOfOffice)
    .where(and(eq(outOfOffice.userId, userId), lt(outOfOffice.startAt, new Date(window.end)), gt(outOfOffice.endAt, new Date(window.start))));
  return rows.map((r) => ({ start: r.start.getTime(), end: r.end.getTime() }));
}

/** The entry covering `at`, if any (the booking page's forwarding notice). */
export async function activeOooFor(db: DbOrTx, userId: string, at: number): Promise<OutOfOfficeRow | null> {
  const [row] = await db
    .select()
    .from(outOfOffice)
    .where(and(eq(outOfOffice.userId, userId), lt(outOfOffice.startAt, new Date(at + 1)), gt(outOfOffice.endAt, new Date(at))));
  return row ?? null;
}

/** Teammates the subject may forward to: people who share a team with them. */
export async function forwardCandidates(db: Database, subjectId: string): Promise<{ id: string; name: string }[]> {
  const mine = await db.select({ teamId: membership.teamId }).from(membership).where(eq(membership.userId, subjectId));
  if (!mine.length) return [];
  const rows = await db
    .selectDistinct({ id: user.id, name: user.name })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(inArray(membership.teamId, mine.map((m) => m.teamId)), ne(membership.userId, subjectId)))
    .orderBy(asc(user.name));
  return rows;
}
