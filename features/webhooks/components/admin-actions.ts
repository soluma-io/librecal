"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import type { ActionState } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { errorSummary, logger } from "@/lib/logger";
import { triggersSchema } from "../server/scoped";
import { WebhookError } from "../server/service";
import { checkWebhookUrl } from "../server/url";
import {
  createAdminWebhook,
  deleteAdminWebhook,
  pingAdminWebhook,
  redeliverAdmin,
  rollAdminWebhookSecret,
  updateAdminWebhook,
} from "./admin-calls";
import { scopeFromFields } from "./webhook-scope";

/**
 * Administration > Integrations > Webhooks: make, change, test and delete a webhook of any scope.
 * Admins only; each action checks again. A success carries no text: the page words it.
 */

/** `secret` once, right after a webhook is made or its secret rolled; `id` of the webhook made. */
export type AdminWebhookState = ActionState & { secret?: string; id?: string };

const FORBIDDEN: AdminWebhookState = {
  status: "error",
  message: "Only instance administrators can change these settings.",
};
const FIX: AdminWebhookState = { status: "error", message: "Please fix the highlighted fields." };

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "That webhook no longer exists.",
  EVENT_TYPE_NOT_FOUND: "That event type no longer exists.",
  LIMIT_REACHED: "You have reached the maximum number of webhooks.",
  NOT_RETRYABLE: "Only failed deliveries can be retried.",
};

function failure(error: unknown): AdminWebhookState {
  if (error instanceof WebhookError) return { status: "error", message: MESSAGES[error.code] ?? "Invalid request." };
  throw error;
}

const idSchema = z.string().min(1).max(64);
const refresh = () => revalidatePath("/admin/integrations", "layout");
const enqueueDelivery = async (deliveryId: string) => {
  await enqueue("webhookDeliver", { deliveryId });
};
const triggersOf = (formData: FormData) => triggersSchema.safeParse(formData.getAll("triggers").map(String));
const activeOf = (formData: FormData) => formData.get("active") === "on";

export async function createAdminWebhookAction(
  _prev: AdminWebhookState,
  formData: FormData,
): Promise<AdminWebhookState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const scope = scopeFromFields(String(formData.get("scopeKind") ?? ""), String(formData.get("scopeTarget") ?? ""));
  const triggers = triggersOf(formData);
  const url = z
    .string()
    .trim()
    .url("Enter a valid URL")
    .max(2048)
    .safeParse(String(formData.get("url") ?? ""));
  if (!scope || !triggers.success || !url.success) {
    return {
      ...FIX,
      fieldErrors: {
        ...(scope ? {} : { scope: "Choose a scope." }),
        ...(triggers.success ? {} : { triggers: triggers.error.issues[0]?.message }),
        ...(url.success ? {} : { url: url.error.issues[0]?.message }),
      },
    };
  }
  const env = getEnv();
  const checked = await checkWebhookUrl(url.data, { allowPrivate: env.WEBHOOK_ALLOW_PRIVATE });
  if (!checked.ok) return { ...FIX, fieldErrors: { url: checked.message } };
  try {
    const made = await createAdminWebhook(getDb(), cipherFromEnv(env), admin.id, {
      scope,
      url: checked.url,
      triggers: triggers.data,
      active: activeOf(formData),
    });
    logger.info("webhooks.created", { webhookId: made.id, actorId: admin.id, scope: scope.kind });
    refresh();
    return { status: "success", id: made.id, secret: made.secret };
  } catch (error) {
    return failure(error);
  }
}

/** Saves a webhook's filters (its triggers) and whether it is active; its address and scope stay as made. */
export async function saveAdminWebhookAction(
  id: string,
  _prev: AdminWebhookState,
  formData: FormData,
): Promise<AdminWebhookState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const triggers = triggersOf(formData);
  if (!triggers.success) return { ...FIX, fieldErrors: { triggers: triggers.error.issues[0]?.message } };
  try {
    await updateAdminWebhook(getDb(), idSchema.parse(id), { triggers: triggers.data, active: activeOf(formData) });
  } catch (error) {
    return failure(error);
  }
  refresh();
  return { status: "success" };
}

export async function deleteAdminWebhookAction(id: string): Promise<AdminWebhookState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  try {
    await deleteAdminWebhook(getDb(), idSchema.parse(id));
  } catch (error) {
    return failure(error);
  }
  logger.info("webhooks.deleted", { webhookId: id, actorId: admin.id });
  refresh();
  return { status: "success" };
}

export async function rollAdminWebhookSecretAction(id: string, _prev: AdminWebhookState): Promise<AdminWebhookState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  try {
    const secret = await rollAdminWebhookSecret(getDb(), cipherFromEnv(getEnv()), idSchema.parse(id));
    return { status: "success", secret };
  } catch (error) {
    return failure(error);
  }
}

export async function pingAdminWebhookAction(id: string, _prev: AdminWebhookState): Promise<AdminWebhookState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  try {
    await pingAdminWebhook({ db: getDb(), enqueue: enqueueDelivery }, idSchema.parse(id));
  } catch (error) {
    if (!(error instanceof WebhookError))
      logger.error("webhook.ping_failed", { webhookId: id, ...errorSummary(error) });
    return failure(error);
  }
  refresh();
  return { status: "success" };
}

export async function redeliverAdminAction(deliveryId: string): Promise<void> {
  const admin = await requireAdminAction();
  if (!admin) return;
  await redeliverAdmin({ db: getDb(), enqueue: enqueueDelivery }, idSchema.parse(deliveryId)).catch(failure);
  refresh();
}
