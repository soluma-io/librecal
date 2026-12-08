import { and, eq } from "drizzle-orm";
import type { Database, DbOrTx, Tx } from "@/db/client";
import { booking, eventType, eventTypeHost, membership, user } from "@/db/schema";
import { teamAuditSource } from "@/features/audit/server/source";
import { ACTIVE, type BookingRow, lockHosts, pgCode } from "@/features/bookings/server/core";
import { refreshDisplay } from "@/features/bookings/server/host-data";
import { findReplacement, swapOrganizer } from "@/features/bookings/server/replacement";
import { TeamError } from "@/features/teams/server/access";
import { type TeamActor, requireTeamFor } from "@/features/teams/server/actor";

/**
 * Manual reassignment (TEAM-011): the organizer, an admin or a manager of the team moves a future
 * round-robin booking to another pool host (a team member) who is free then. Only the organizer moves. Like member
 * removal, it checks schedules and bookings, not external calendars (no network I/O under locks).
 */

export type ReassignErrorCode = "NOT_FOUND" | "FORBIDDEN" | "NOT_ROUND_ROBIN" | "IN_PAST" | "NOT_A_HOST" | "HOST_BUSY" | "NO_FREE_HOST" | "AWAITING_PAYMENT";

export class ReassignError extends Error {
  constructor(public readonly code: ReassignErrorCode) {
    super(code);
    this.name = "ReassignError";
  }
}

export type ReassignHooks = { onReassigned: (tx: Tx, row: BookingRow, fromUserId: string) => Promise<void> };
export type ReassignCandidate = { userId: string; name: string; free: boolean };

type Context = { row: BookingRow; et: typeof eventType.$inferSelect };

/** Reads the booking and authorizes the actor (the organizer, or an admin or manager of the team). */
async function authorize(db: DbOrTx, actor: TeamActor, bookingId: string): Promise<Context> {
  const [row] = await db.select().from(booking).where(eq(booking.id, bookingId));
  if (!row) throw new ReassignError("NOT_FOUND");
  const [et] = await db.select().from(eventType).where(eq(eventType.id, row.eventTypeId));
  if (!et) throw new ReassignError("NOT_FOUND");
  if (row.organizerId !== actor.id) {
    if (!et.teamId) throw new ReassignError("NOT_FOUND");
    try {
      await requireTeamFor(db, actor, et.teamId, "manage");
    } catch (error) {
      if (error instanceof TeamError) throw new ReassignError(error.code === "FORBIDDEN" ? "FORBIDDEN" : "NOT_FOUND");
      throw error;
    }
  }
  return { row, et };
}

/**
 * PAY-003: a booking still waiting for its payment stays with its host. There is no payment flow
 * for a reassignment yet, so the server refuses it whatever the client sends.
 */
function assertNotAwaitingPayment(row: BookingRow) {
  if (row.status === "awaiting_payment") throw new ReassignError("AWAITING_PAYMENT");
}

function assertReassignable({ row, et }: Context, now: number) {
  if (et.schedulingType !== "round_robin") throw new ReassignError("NOT_ROUND_ROBIN");
  if (row.startAt.getTime() <= now) throw new ReassignError("IN_PAST");
  assertNotAwaitingPayment(row);
}

/** Non-fixed pool hosts who are still team members. */
async function poolOf(db: DbOrTx, et: Context["et"]) {
  if (!et.teamId) return [];
  return db
    .select({ userId: eventTypeHost.userId, name: user.name })
    .from(eventTypeHost)
    .innerJoin(user, eq(user.id, eventTypeHost.userId))
    .innerJoin(membership, and(eq(membership.userId, eventTypeHost.userId), eq(membership.teamId, et.teamId)))
    .where(and(eq(eventTypeHost.eventTypeId, et.id), eq(eventTypeHost.isFixed, false)));
}

export async function listReassignCandidates(
  db: Database,
  actor: TeamActor,
  bookingId: string,
  now: number,
): Promise<ReassignCandidate[]> {
  const ctx = await authorize(db, actor, bookingId);
  assertReassignable(ctx, now);
  const pool = await poolOf(db, ctx.et);
  const ids = pool.map((p) => p.userId);
  return db.transaction(async (tx) => {
    const out: ReassignCandidate[] = [];
    for (const p of pool) {
      if (p.userId === ctx.row.organizerId) continue;
      const free = await findReplacement(tx, ctx.row, { exclude: ids.filter((id) => id !== p.userId), now });
      out.push({ userId: p.userId, name: p.name, free: free !== null });
    }
    return out;
  });
}

export async function reassignBooking(
  db: Database,
  input: { actorId: TeamActor; bookingId: string; toUserId?: string; reason?: string; now: number },
  hooks: ReassignHooks,
): Promise<{ booking: BookingRow; fromUserId: string; toUserId: string }> {
  const { bookingId, toUserId, reason, now } = input;
  const actorId = input.actorId.id;
  const first = await authorize(db, input.actorId, bookingId);
  assertReassignable(first, now);
  const poolIds = (await poolOf(db, first.et)).map((p) => p.userId);
  const [actor] = await db.select({ name: user.name }).from(user).where(eq(user.id, actorId));
  try {
    return await refreshDisplay(
      db.transaction(async (tx) => {
        // Host locks first, in the same order as bookings and member removal.
        await lockHosts(tx, [first.row.organizerId, ...poolIds]);
        const [row] = await tx.select().from(booking).where(eq(booking.id, bookingId)).for("update");
        if (!row || !(ACTIVE as readonly string[]).includes(row.status) || row.organizerId !== first.row.organizerId) throw new ReassignError("NOT_FOUND");
        if (row.startAt.getTime() <= now) throw new ReassignError("IN_PAST");
        assertNotAwaitingPayment(row); // re-checked under the lock
        const from = row.organizerId;

        let to: string;
        let selectorReason: string | null = null;
        if (toUserId) {
          if (toUserId === from || !poolIds.includes(toUserId)) throw new ReassignError("NOT_A_HOST");
          const free = await findReplacement(tx, row, { exclude: poolIds.filter((id) => id !== toUserId), now });
          if (!free) throw new ReassignError("HOST_BUSY");
          to = toUserId;
        } else {
          const pick = await findReplacement(tx, row, { exclude: [from], now });
          if (!pick) throw new ReassignError("NO_FREE_HOST");
          to = pick.userId;
          selectorReason = pick.reason;
        }

        const note = `Reassigned by ${actor?.name ?? "a team manager"}${reason ? `: ${reason}` : "."}${selectorReason ? ` ${selectorReason}` : ""}`;
        const next = await swapOrganizer(tx, row, from, to, note, { kind: toUserId ? "manual" : "automatic", actorId, reason: reason ?? null, source: teamAuditSource(input.actorId) });
        // A pending request just changes hands; a confirmed meeting gets emails and a calendar move.
        if (next.status === "accepted") await hooks.onReassigned(tx, next, from);
        return { booking: next, fromUserId: from, toUserId: to };
      }),
    );
  } catch (e) {
    if (pgCode(e) === "23P01") throw new ReassignError("HOST_BUSY");
    throw e;
  }
}
