"use server";

import { getDb } from "@/db/client";
import { sendBookingEmails } from "@/features/bookings/server/send";
import { getIntegrationDeps } from "@/features/calendars/server/runtime";
import { syncCancelled } from "@/features/calendars/server/sync";
import { deletionPayments } from "@/features/payments/server/runtime";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { deleteAccount } from "./service";

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  // Account security: never by an administrator signed in as the member (ADM-016).
  const user = await requireUser({ access: "account" });
  const confirmation = String(formData.get("confirm") ?? "").trim().toLowerCase();
  if (confirmation !== user.email.toLowerCase()) {
    return { status: "error", message: "Type your email address exactly to confirm.", fieldErrors: { confirm: "Doesn't match" } };
  }
  // External events/meetings must go before the credentials are deleted with the account.
  const db = getDb();
  const { cancelled, notify } = await deleteAccount(db, user.id, Date.now(), {
    payments: await deletionPayments(db),
    cleanupExternal: (bookingId) => syncCancelled(getIntegrationDeps(), bookingId),
  });
  for (const details of notify) {
    // Attendees only: the host account no longer exists.
    await sendBookingEmails({ kind: "cancelled", details, skipHost: true });
  }
  logger.info("account.deleted", { cancelledBookings: cancelled });
  // The client does a full page load afterwards so no state of the deleted account survives.
  return { status: "success", message: "Your account was deleted." };
}
