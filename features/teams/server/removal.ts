import { and, eq, gt, inArray } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { booking, bookingHost, eventType, eventTypeHost, membership, workflow } from "@/db/schema";
import { ACTIVE, type BookingRow, deactivate, lockHosts } from "@/features/bookings/server/core";
import { refreshDisplay } from "@/features/bookings/server/host-data";
import { findReplacement, swapOrganizer } from "@/features/bookings/server/replacement";
import { requireTeam, TeamError } from "./access";
import { type AuditSource, teamAuditSource } from "@/features/audit/server/source";
import { type TeamActor } from "./actor";
import { personLabel, recordTeamEvent } from "./audit";
import { detachCopies } from "./event-types";

/**
 * Removing a member (TEAM-002, TEAM-003): admins only; nobody leaves a team on their own. What they
 * created for the team stays with the team. The admin chooses what happens to the member's future
 * bookings of team event types:
 *
 * - `cancel`: they are cancelled (attendees are emailed through the booking job);
 * - `reassign`: a round-robin booking goes to another pool host who is free then (picked like a
 *   new booking), a collective booking simply continues without them. When nobody is free, the
 *   booking is cancelled instead.
 *
 * Reassignment checks each candidate's schedule and bookings, not their external calendars (those
 * need network I/O, which never runs under the host locks).
 */

export type RemovalHooks = {
  onCancelled: (tx: Tx, row: BookingRow) => Promise<void>;
  onReassigned: (tx: Tx, row: BookingRow, fromUserId: string) => Promise<void>;
};

export type RemovalResult = { cancelled: number; reassigned: number };

const CANCEL_REASON = "The host is no longer available.";

async function futureTeamBookings(tx: Tx, teamId: string, userId: string, now: number) {
  return tx
    .select({ booking })
    .from(booking)
    .innerJoin(bookingHost, and(eq(bookingHost.bookingId, booking.id), eq(bookingHost.userId, userId), eq(bookingHost.active, true)))
    .innerJoin(eventType, eq(eventType.id, booking.eventTypeId))
    .where(and(eq(eventType.teamId, teamId), inArray(booking.status, [...ACTIVE]), gt(booking.endAt, new Date(now))))
    .orderBy(booking.startAt)
    .for("update", { of: booking });
}

async function cancelOne(tx: Tx, row: BookingRow, now: number, hooks: RemovalHooks) {
  await deactivate(tx, row.id);
  const [next] = await tx
    .update(booking)
    .set({ status: "cancelled", manageTokenSealed: null, cancelledBy: "host", cancellationReason: CANCEL_REASON, cancelledAt: new Date(now), sequence: row.sequence + 1 })
    .where(eq(booking.id, row.id))
    .returning();
  await hooks.onCancelled(tx, next);
}

/** No replacement is free: the leaver drops out and the next co-host becomes the organizer. */
async function dropHostPromote(tx: Tx, row: BookingRow, leaving: string, organizer: string): Promise<BookingRow> {
  await tx.delete(bookingHost).where(and(eq(bookingHost.bookingId, row.id), eq(bookingHost.userId, leaving)));
  const [next] = await tx.update(booking).set({ organizerId: organizer, sequence: row.sequence + 1 }).where(eq(booking.id, row.id)).returning();
  return next;
}

async function reassignOne(tx: Tx, row: BookingRow, leaving: string, actorId: string, now: number, hooks: RemovalHooks, source: AuditSource): Promise<boolean> {
  const hosts = await tx.select().from(bookingHost).where(eq(bookingHost.bookingId, row.id));
  const others = hosts.filter((h) => h.userId !== leaving);
  if (row.organizerId !== leaving) {
    // A round-robin group host leaves (TEAM-014): the next free host of the same group steps in.
    const [slot] = await tx
      .select({ groupId: eventTypeHost.groupId, isFixed: eventTypeHost.isFixed, schedulingType: eventType.schedulingType })
      .from(eventTypeHost)
      .innerJoin(eventType, eq(eventType.id, eventTypeHost.eventTypeId))
      .where(and(eq(eventTypeHost.eventTypeId, row.eventTypeId), eq(eventTypeHost.userId, leaving)));
    if (slot?.schedulingType === "round_robin" && !slot.isFixed) {
      const stepIn = await findReplacement(tx, row, { exclude: [leaving, ...others.map((o) => o.userId)], now, groupOf: slot.groupId ?? "" });
      if (stepIn) {
        const next = await swapOrganizer(tx, row, leaving, stepIn.userId, null, { kind: "member_removed", actorId, reason: null, source }, { keepOrganizer: true });
        if (next.status === "accepted") await hooks.onReassigned(tx, next, leaving);
        return true;
      }
    }
    // Otherwise (a collective co-host, or nobody free in the group) the meeting goes on with the others.
    await tx.delete(bookingHost).where(and(eq(bookingHost.bookingId, row.id), eq(bookingHost.userId, leaving)));
    return true;
  }
  const replacement = await findReplacement(tx, row, { exclude: [leaving], now });
  const organizer = replacement?.userId ?? (others.length ? others[0].userId : null);
  if (!organizer) return false;
  const next = replacement
    ? await swapOrganizer(tx, row, leaving, replacement.userId, `Reassigned after the previous host left the team. ${replacement.reason}`, { kind: "member_removed", actorId, reason: null, source })
    : await dropHostPromote(tx, row, leaving, organizer);
  // Pending requests just change hands: the new host finds them under "Unconfirmed" and the
  // attendee's request stands; confirmed meetings get emails and move calendars.
  if (next.status === "accepted") await hooks.onReassigned(tx, next, leaving);
  return true;
}

export async function removeMember(
  db: Database,
  input: { actorId: TeamActor; teamId: string; userId: string; futureBookings: "reassign" | "cancel"; now: number },
  hooks: RemovalHooks,
): Promise<RemovalResult> {
  const actor = input.actorId;
  const by = input.actorId.id;
  const source = teamAuditSource(actor);
  return refreshDisplay(db.transaction(async (tx) => {
    await requireTeam(tx, actor, input.teamId, "admin");
    // The membership row is locked, so two removals of the same person can't both run.
    const [target] = await tx
      .select({ userId: membership.userId })
      .from(membership)
      .where(and(eq(membership.teamId, input.teamId), eq(membership.userId, input.userId)))
      .for("update");
    if (!target) throw new TeamError("MEMBER_NOT_FOUND");

    // Host locks before any booking row lock: the same order as booking and rescheduling, so a
    // concurrent reschedule can't deadlock with this, and no new booking for the leaver slips in.
    const teamHosts = await tx
      .select({ userId: eventTypeHost.userId })
      .from(eventTypeHost)
      .innerJoin(eventType, eq(eventType.id, eventTypeHost.eventTypeId))
      .where(eq(eventType.teamId, input.teamId));
    await lockHosts(tx, [input.userId, ...teamHosts.map((h) => h.userId)]);
    const result = { cancelled: 0, reassigned: 0 };
    for (const { booking: row } of await futureTeamBookings(tx, input.teamId, input.userId, input.now)) {
      // PAY-003: a booking still waiting for its payment is never handed over; it is released.
      const handOver = input.futureBookings === "reassign" && !(row.status === "awaiting_payment" && row.organizerId === input.userId);
      if (handOver && (await reassignOne(tx, row, input.userId, by, input.now, hooks, source))) result.reassigned += 1;
      else {
        await cancelOne(tx, row, input.now, hooks);
        result.cancelled += 1;
      }
    }
    const teamTypes = tx.select({ id: eventType.id }).from(eventType).where(eq(eventType.teamId, input.teamId));
    await tx.delete(eventTypeHost).where(and(eq(eventTypeHost.userId, input.userId), inArray(eventTypeHost.eventTypeId, teamTypes)));
    // Their own workflows on the team's event types would keep mailing booking data to someone outside the team.
    await tx.delete(workflow).where(and(eq(workflow.ownerUserId, input.userId), inArray(workflow.eventTypeId, teamTypes)));
    // Their copies of managed event types stay as plain personal event types.
    await detachCopies(tx, and(eq(eventType.ownerUserId, input.userId), inArray(eventType.parentId, teamTypes)));
    await tx.delete(membership).where(and(eq(membership.teamId, input.teamId), eq(membership.userId, input.userId)));
    await recordTeamEvent(tx, source, "team.member_removed", { id: input.teamId }, {
      userId: input.userId,
      label: await personLabel(tx, input.userId),
      futureBookings: input.futureBookings,
      ...result,
    });
    return result;
  }));
}
