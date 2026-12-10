"use server";

import { revalidatePath } from "next/cache";
import { EntitlementError } from "@/lib/entitlements";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { user } from "@/db/schema";
import { AccountDeletionStopped, assertCanSettle, deleteAccount } from "@/features/account/server/service";
import { recordAuditSafely } from "@/features/audit/server/record";
import { requestAuditSource } from "@/features/audit/server/request";
import { sourceFields } from "@/features/audit/server/source";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { getIntegrationDeps } from "@/features/calendars/server/runtime";
import { syncCancelled } from "@/features/calendars/server/sync";
import { deletionEmails, deletionPayments } from "@/features/payments/server/runtime";
import type { ActionState } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { errorSummary, logger } from "@/lib/logger";
import { type AdminActionResult, prepareUserDeletion, setUserDisabled, setUserRole } from "./service";

const FORBIDDEN: ActionState = { status: "error", message: "Only admins can manage accounts." };

const REFUSALS = {
  SELF: "You can't remove your own access. Ask another admin.",
  LAST_ADMIN: "This is the last active admin. Make someone else an admin first.",
  NOT_FOUND: "This account no longer exists.",
} as const;

const PAYMENTS_OFF = "This account’s bookings have payments to refund or close ({count}), but payments are switched off. Turn them on in Settings > Payments, then delete the account again.";
const PROVIDER_FAILED =
  "The account was not deleted: Stripe did not accept {count} refunds or checkout closes. It stays disabled, without administrator rights, and its upcoming bookings are cancelled, with their attendees told. Try deleting it again in a few minutes. If it keeps failing, refund the payment or expire the checkout in Stripe’s dashboard, then delete it again.";

const userId = z.string().min(1).max(100);
const roleInput = z.object({ userId, role: z.enum(["user", "admin"]) });
const disabledInput = z.object({ userId, disabled: z.enum(["true", "false"]).transform((v) => v === "true") });
const deleteInput = z.object({ userId, confirm: z.string().trim().toLowerCase() });

function done(result: AdminActionResult, success: string, log: Record<string, unknown>): ActionState {
  if (!result.allowed) return { status: "error", message: REFUSALS[result.reason] };
  logger.info("admin.user_updated", log);
  revalidatePath("/settings", "layout");
  invalidatePublicContext(); // disabled hosts stop taking bookings
  return { status: "success", message: success };
}

export async function setUserRoleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = roleInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const { userId: target, role } = parsed.data;
  const result = await setUserRole(getDb(), admin.id, target, role, await requestAuditSource(admin));
  return done(result, role === "admin" ? "Now an admin." : "Now a member.", { action: role === "admin" ? "promote" : "demote", targetId: target, actorId: admin.id });
}

export async function setUserDisabledAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = disabledInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const { userId: target, disabled } = parsed.data;
  let result;
  try {
    result = await setUserDisabled(getDb(), admin.id, target, disabled, new Date(), await requestAuditSource(admin));
  } catch (error) {
    if (error instanceof EntitlementError) return { status: "error", message: error.message };
    throw error;
  }
  return done(result, disabled ? "Account disabled and signed out." : "Account enabled.", { action: disabled ? "disable" : "enable", targetId: target, actorId: admin.id });
}

/** Deletes someone else's account (ADM-009), cancelling their bookings like a self-deletion (ADM-006). */
export async function deleteUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = deleteInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const db = getDb();
  const { userId: target, confirm } = parsed.data;
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, target));
  if (!row) return { status: "error", message: REFUSALS.NOT_FOUND };
  if (confirm !== row.email.toLowerCase()) {
    return { status: "error", message: "Type the account's email address exactly to confirm.", fieldErrors: { confirm: "Doesn't match" } };
  }
  const source = await requestAuditSource(admin);
  const payments = await deletionPayments(db);
  let deleted;
  try {
    // Refused before the account is demoted and disabled when its money can't be settled.
    await assertCanSettle(db, target, Date.now(), payments);
    const prepared = await prepareUserDeletion(db, admin.id, target, new Date(), source);
    if (!prepared.allowed) return { status: "error", message: REFUSALS[prepared.reason] };
    deleted = await deleteAccount(db, target, Date.now(), {
      payments,
      emails: await deletionEmails(),
      cleanupExternal: (bookingId) => syncCancelled(getIntegrationDeps(), bookingId),
    });
  } catch (error) {
    if (error instanceof AccountDeletionStopped) {
      // Nothing was deleted. The bookings it cancelled before it stopped stay cancelled; their attendees' emails are queued.
      logger.warn("admin.user_delete_stopped", { targetId: target, actorId: admin.id, reason: error.reason, ...error.unsettled });
      revalidatePath("/settings", "layout");
      const count = String(error.unsettled.checkouts + error.unsettled.refunds);
      return { status: "error", message: (error.reason === "payments_off" ? PAYMENTS_OFF : PROVIDER_FAILED).replace("{count}", count) };
    }
    // The account is already disabled and signed out; deleting again retries the rest.
    logger.error("admin.user_delete_failed", { targetId: target, actorId: admin.id, ...errorSummary(error) });
    revalidatePath("/settings", "layout");
    return { status: "error", message: "The account was disabled, but deleting it failed. Try deleting it again." };
  }
  // ADM-010: recorded once the account is gone (the row outlives it: no foreign key).
  await recordAuditSafely(db, {
    action: "user.deleted",
    ...sourceFields(source),
    target: { type: "user", id: target, label: row.email },
    data: { cancelledBookings: deleted.cancelled },
  });
  return done({ allowed: true }, "Account deleted.", { action: "delete", targetId: target, actorId: admin.id, cancelledBookings: deleted.cancelled });
}
