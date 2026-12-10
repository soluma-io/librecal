"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { bookingActionJobs } from "@/features/api/server/booking-jobs";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { type BulkItemResult, bulkCancel, bulkNoShow, bulkRequestReschedule, MAX_BULK } from "./bulk";
import { sessionActor } from "@/features/teams/server/actor";
import { organizationAppUrl } from "@/lib/tenant/origin";

const ids = z.array(z.string().max(64)).min(1).max(MAX_BULK);

const cancelSchema = z.object({ bookingIds: ids, reason: z.string().trim().max(500).optional() });
const rescheduleSchema = z.object({ bookingIds: ids, message: z.string().trim().max(500).optional() });
const noShowSchema = z.object({ bookingIds: ids, who: z.enum(["host", "attendees"]), noShow: z.boolean() });

export type BulkActionState = ActionState & { results?: BulkItemResult[] };

const INVALID: BulkActionState = { status: "error", message: "Invalid request." };

/** "3 cancelled, 1 could not be changed". */
function summarize(results: BulkItemResult[], verb: string): BulkActionState {
  const done = results.filter((r) => r.ok).length;
  const failed = results.length - done;
  const parts = [done ? `${done} ${verb}` : null, failed ? `${failed} could not be changed` : null].filter(Boolean);
  revalidatePath("/bookings");
  return { status: failed && !done ? "error" : "success", message: parts.join(", "), results };
}

export async function bulkCancelAction(payload: unknown): Promise<BulkActionState> {
  const user = await requireUser();
  const parsed = cancelSchema.safeParse(payload);
  if (!parsed.success) return INVALID;
  const results = await bulkCancel(getDb(), bookingActionJobs, {
    actorId: sessionActor(user),
    ...parsed.data,
    now: Date.now(),
  });
  return summarize(results, "cancelled");
}

export async function bulkRequestRescheduleAction(payload: unknown): Promise<BulkActionState> {
  const user = await requireUser();
  const parsed = rescheduleSchema.safeParse(payload);
  if (!parsed.success) return INVALID;
  const env = getEnv();
  const results = await bulkRequestReschedule(getDb(), cipherFromEnv(env), bookingActionJobs, { actorId: user.id, ...parsed.data, now: Date.now(), appUrl: await organizationAppUrl() });
  return summarize(results, "asked for a new time");
}

export async function bulkNoShowAction(payload: unknown): Promise<BulkActionState> {
  const user = await requireUser();
  const parsed = noShowSchema.safeParse(payload);
  if (!parsed.success) return INVALID;
  const results = await bulkNoShow(getDb(), bookingActionJobs, { actorId: user.id, ...parsed.data, now: Date.now() });
  return summarize(results, parsed.data.noShow ? "marked as no-show" : "no-show cleared");
}
