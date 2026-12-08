"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { fromDrizzle } from "pg-boss";
import { z } from "zod";
import { getDb } from "@/db/client";
import { requestAuditSource } from "@/features/audit/server/request";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { enqueue } from "@/lib/jobs/enqueue";
import { listReassignCandidates, type ReassignCandidate, reassignBooking, ReassignError, type ReassignErrorCode } from "./reassign";
import { sessionActor } from "@/features/teams/server/actor";

/** What the dialog says for each refusal (the API's own wording speaks of the caller's role there). */
const MESSAGES: Record<ReassignErrorCode, string> = {
  NOT_FOUND: "This booking can't be reassigned anymore.",
  FORBIDDEN: "Only the organizer, an admin or the team's manager can reassign this booking.",
  NOT_ROUND_ROBIN: "Only round-robin bookings can be reassigned.",
  IN_PAST: "This booking has already started or is over.",
  NOT_A_HOST: "That person isn't another host of this event type.",
  HOST_BUSY: "That host is busy at this time.",
  NO_FREE_HOST: "No other host is free at this time.",
  AWAITING_PAYMENT: "This booking is waiting for its payment and stays with its host.",
};

/** The dialog's "Pick automatically" choice. */
const AUTO = "__auto";

const schema = z.object({
  bookingId: z.string().min(1).max(64),
  toUserId: z.string().min(1).max(64),
  reason: z.string().trim().max(500).optional(),
});

/** The organizer, an admin or the team's manager moves a round-robin booking to another host (TEAM-011); the service authorizes. */
export async function reassignAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = schema.safeParse({ bookingId: formData.get("bookingId"), toUserId: formData.get("toUserId") || AUTO, reason: formData.get("reason") || undefined });
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  try {
    await reassignBooking(
      getDb(),
      {
        actorId: { ...sessionActor(user), source: await requestAuditSource(user) },
        bookingId: parsed.data.bookingId,
        toUserId: parsed.data.toUserId === AUTO ? undefined : parsed.data.toUserId,
        reason: parsed.data.reason,
        now: Date.now(),
      },
      {
        // Queued in the reassigning transaction: the emails, calendar move and webhook can't be lost.
        onReassigned: async (tx, row, fromUserId) => {
          await enqueue("bookingProcess", { bookingId: row.id, event: "reassigned", previousOrganizerId: fromUserId }, { db: fromDrizzle(tx, sql) });
        },
      },
    );
  } catch (error) {
    if (error instanceof ReassignError) return { status: "error", message: MESSAGES[error.code] };
    throw error;
  }
  revalidatePath("/bookings");
  return { status: "success", message: "The booking has a new host." };
}

/** The pool hosts a booking can move to, and whether each is free then; for the reassign dialog. Empty when the caller may not reassign it. */
export async function loadReassignCandidates(bookingId: string): Promise<ReassignCandidate[]> {
  const user = await requireUser({ access: "read" });
  if (!bookingId || bookingId.length > 64) return [];
  try {
    return await listReassignCandidates(getDb(), sessionActor(user), bookingId, Date.now());
  } catch (error) {
    if (error instanceof ReassignError) return [];
    throw error;
  }
}
