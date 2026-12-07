"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { booking, user } from "@/db/schema";
import { TeamError } from "@/features/teams/server/access";
import { sessionActor } from "@/features/teams/server/actor";
import { startNoShowWorkflows } from "@/features/workflows/server/start";
import { emitWebhooks } from "@/features/webhooks/server/emit";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { logger } from "@/lib/logger";
import { verifyAction } from "@/lib/security/signed-links";
import { BookingFailure } from "./core";
import { setNoShow } from "./decisions";
import { setTeamNoShow } from "./team-list";
import { applyDecision, DECISION_MESSAGES as MESSAGES } from "./decide";

/** Host decisions (BKG-012) and no-show marks (BKG-013). */

const decisionSchema = z.object({
  bookingId: z.string().min(1).max(64),
  decision: z.enum(["accept", "reject"]),
  reason: z.string().trim().max(500).optional(),
});

/** Dashboard accept/reject (BKG-012). */
export async function decideBookingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  const parsed = decisionSchema.safeParse({ bookingId: formData.get("bookingId"), decision: formData.get("decision"), reason: formData.get("reason") || undefined });
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  try {
    await applyDecision({ ...parsed.data, hostId: me.id, hostUsername: me.username });
  } catch (error) {
    if (error instanceof BookingFailure) return { status: "error", message: MESSAGES[error.code] ?? "That didn't work." };
    throw error;
  }
  revalidatePath("/bookings");
  revalidatePath("/dashboard");
  return { status: "success", message: parsed.data.decision === "accept" ? "Booking accepted. The invitee has been notified." : "Booking rejected. The invitee has been notified." };
}

const signedSchema = z.object({
  uid: z.string().min(1).max(64),
  decision: z.enum(["accept", "reject"]),
  exp: z.coerce.number().int(),
  sig: z.string().min(10).max(100),
  reason: z.string().trim().max(500).optional(),
});

/**
 * One-click decision from the host's email (BKG-012). The emailed link opens a confirmation
 * page (GET never changes anything, so link scanners can't accept bookings); this POST verifies
 * the signature, which binds booking, action and expiry.
 */
export async function decideBySignatureAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signedSchema.safeParse({
    uid: formData.get("uid"),
    decision: formData.get("decision"),
    exp: formData.get("exp"),
    sig: formData.get("sig"),
    reason: formData.get("reason") || undefined,
  });
  if (!parsed.success) return { status: "error", message: "This link is invalid." };
  const db = getDb();
  const [row] = await db.select({ id: booking.id, organizerId: booking.organizerId }).from(booking).where(eq(booking.uid, parsed.data.uid));
  const valid = row && verifyAction(getEnv().AUTH_SECRET, { subject: row.id, action: parsed.data.decision, expiresAt: parsed.data.exp }, parsed.data.sig, Date.now());
  if (!row || !valid) return { status: "error", message: "This link is invalid or has expired. Open your bookings dashboard instead." };
  const [host] = await db.select({ username: user.username }).from(user).where(eq(user.id, row.organizerId));
  try {
    await applyDecision({ bookingId: row.id, hostId: row.organizerId, hostUsername: host?.username, decision: parsed.data.decision, reason: parsed.data.reason });
  } catch (error) {
    if (error instanceof BookingFailure) return { status: "error", message: MESSAGES[error.code] ?? "That didn't work." };
    throw error;
  }
  return { status: "success", message: parsed.data.decision === "accept" ? "Accepted. The invitee has been notified." : "Rejected. The invitee has been notified." };
}

const noShowSchema = z.object({
  bookingId: z.string().min(1).max(64),
  /** From a team's view: the mark goes through the team (an admin or its manager), not the host's own right. */
  teamId: z.string().min(1).max(64).optional(),
  target: z.union([z.literal("host"), z.string().min(1).max(64)]),
  noShow: z.boolean(),
});

/** BKG-013: marks the host or one attendee as no-show; webhooks are told. */
export async function noShowAction(raw: unknown): Promise<ActionState> {
  const me = await requireUser();
  const parsed = noShowSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const { bookingId, teamId, target, noShow } = parsed.data;
  const mark = { bookingId, target: target === "host" ? ("host" as const) : { attendeeId: target }, noShow, now: Date.now() };
  try {
    if (teamId) await setTeamNoShow(getDb(), { ...mark, actor: sessionActor(me), teamId });
    else await setNoShow(getDb(), { ...mark, hostId: me.id });
  } catch (error) {
    if (error instanceof BookingFailure) return { status: "error", message: MESSAGES[error.code] ?? "That didn't work." };
    // No longer one who runs the team (the sheet offered it when they did).
    if (error instanceof TeamError) return { status: "error", message: "That didn't work." };
    throw error;
  }
  await emitWebhooks(
    { db: getDb(), enqueue: async (deliveryId) => void (await enqueue("webhookDeliver", { deliveryId })) },
    { trigger: "BOOKING_NO_SHOW_UPDATED", bookingId },
  ).catch((error) => logger.error("webhooks.no_show_emit_failed", { bookingId, message: error instanceof Error ? error.message : "error" }));
  await startNoShowWorkflows(getDb(), async (key, payload, options) => void (await enqueue(key, payload, options)), bookingId, Date.now()).catch((error) =>
    logger.error("workflows.no_show_start_failed", { bookingId, message: error instanceof Error ? error.message : "error" }),
  );
  revalidatePath("/bookings");
  return { status: "success", message: "Saved." };
}
