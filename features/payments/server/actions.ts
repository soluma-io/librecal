"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { paymentKeysSchema } from "../schemas";
import { clearPaymentSettings, savePaymentSettings } from "./config";

/**
 * Settings > Payments (PAY-001): an administrator saves or removes the instance's Stripe keys.
 * Admins only, checked here. The keys are sealed before they are stored and never come back to
 * the browser; the page shows only their last characters.
 */

const FORBIDDEN: ActionState = { status: "error", message: "Only instance administrators can change these settings." };
const FROM_ENV: ActionState = { status: "error", message: "The Stripe keys are set in the server environment. Change them there." };

const fromEnv = () => {
  const env = getEnv();
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
};

const refresh = () => {
  revalidatePath("/settings/payments");
  // The editors' Payment section and the booking pages ask whether payments are available.
  revalidatePath("/", "layout");
};

export async function savePaymentKeysAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  if (fromEnv()) return FROM_ENV;
  const parsed = parsePayload(formData, paymentKeysSchema);
  if (!parsed.ok) return parsed.state;
  await savePaymentSettings(getDb(), cipherFromEnv(getEnv()), parsed.data, admin.id);
  logger.info("payments.settings_saved", { actorId: admin.id });
  refresh();
  return { status: "success", message: "Stripe is connected." };
}

export async function disconnectPaymentsAction(): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  if (fromEnv()) return FROM_ENV;
  await clearPaymentSettings(getDb(), admin.id);
  logger.info("payments.settings_cleared", { actorId: admin.id });
  refresh();
  return { status: "success", message: "Stripe is disconnected." };
}
