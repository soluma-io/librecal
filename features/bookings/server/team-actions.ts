"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fromDrizzle } from "pg-boss";
import { z } from "zod";
import { getDb } from "@/db/client";
import { TeamError } from "@/features/teams/server/access";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { enqueue } from "@/lib/jobs/enqueue";
import { cancelNotice } from "../booking-link";
import { BookingFailure, cancelByTeamAdmin } from "./service";
import { sessionActor } from "@/features/teams/server/actor";

const schema = z.object({
  teamId: z.string().min(1).max(64),
  bookingId: z.string().min(1).max(64),
  reason: z.string().trim().max(500).optional(),
});

const REASON_REQUIRED = "Please give a reason for cancelling.";

/** An admin or the team's manager cancels any booking of the team's event types (TEAM-013). */
export async function teamAdminCancelAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = schema.safeParse({ teamId: formData.get("teamId"), bookingId: formData.get("bookingId"), reason: formData.get("reason") || undefined });
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  let notice: ReturnType<typeof cancelNotice>;
  try {
    const cancelled = await cancelByTeamAdmin(getDb(), {
      actorId: sessionActor(user),
      teamId: parsed.data.teamId,
      bookingId: parsed.data.bookingId,
      reason: parsed.data.reason,
      now: Date.now(),
      // Queued in the cancelling transaction: the calendar cleanup and emails can't be lost.
      onCommit: async (tx, cancelled) => {
        await enqueue("bookingProcess", { bookingId: cancelled.id, event: "cancelled" }, { db: fromDrizzle(tx, sql) });
      },
    });
    notice = cancelNotice(cancelled.payment);
  } catch (error) {
    if (error instanceof TeamError) return { status: "error", message: "Only an admin or the team's manager can do that." };
    if (error instanceof BookingFailure && error.code === "REASON_REQUIRED") {
      // Shown under the reason field.
      return { status: "error", message: REASON_REQUIRED, fieldErrors: { reason: REASON_REQUIRED } };
    }
    if (error instanceof BookingFailure) return { status: "error", message: "This booking can't be cancelled anymore." };
    throw error;
  }
  revalidatePath("/bookings");
  // Back to the team's list, where the confirmation is shown.
  redirect(`/bookings?${new URLSearchParams({ team: parsed.data.teamId, notice })}`);
}
