"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { sessionActor } from "@/features/teams/server/actor";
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
  adminCreateWebhook,
  adminDeleteWebhook,
  adminPingWebhook,
  adminRedeliver,
  adminRollWebhookSecret,
  adminUpdateWebhook,
  ForbiddenError,
} from "./admin-calls";
import { parseWebhookTarget } from "./webhook-scope";

/**
 * Administration > Integrations > Webhooks: make, change, test and delete a webhook of any scope,
 * under the names of the webhook services' admin actions. Admins only; each action checks again.
 * A success carries no text: the page words it.
 */

/** `secret` once, right after a webhook is made or its secret rolled; `id` of the webhook made. */
export type WebhookActionState = ActionState & { secret?: string; id?: string };

const FORBIDDEN: WebhookActionState = {
  status: "error",
  message: "Only instance administrators can change these settings.",
};
const FIX: WebhookActionState = { status: "error", message: "Please fix the highlighted fields." };

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "That webhook no longer exists.",
  EVENT_TYPE_NOT_FOUND: "That event type no longer exists.",
  LIMIT_REACHED: "You have reached the maximum number of webhooks.",
  NOT_RETRYABLE: "Only failed deliveries can be retried.",
};

function failure(error: unknown): WebhookActionState {
  if (error instanceof ForbiddenError) return FORBIDDEN;
  if (error instanceof WebhookError) return { status: "error", message: MESSAGES[error.code] ?? "Invalid request." };
  throw error;
}

async function adminActor() {
  const admin = await requireAdminAction();
  return admin ? sessionActor(admin) : null;
}

const idSchema = z.string().min(1).max(64);
const refresh = () => revalidatePath("/admin/integrations", "layout");
const enqueueDelivery = async (deliveryId: string) => {
  await enqueue("webhookDeliver", { deliveryId });
};

/**
 * Create (id null) or save one webhook. Fields: url, triggers (repeated), scope (token, required),
 * active ("true"/"false", default true). Create answers with the id and the secret, once.
 */
export async function saveWebhookAction(
  id: string | null,
  _prev: WebhookActionState,
  formData: FormData,
): Promise<WebhookActionState> {
  const actor = await adminActor();
  if (!actor) return FORBIDDEN;
  const scope = parseWebhookTarget(String(formData.get("scope") ?? ""));
  const triggers = triggersSchema.safeParse(formData.getAll("triggers").map(String));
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
  const input = { scope, url: checked.url, triggers: triggers.data, active: formData.get("active") !== "false" };
  try {
    if (id === null) {
      const made = await adminCreateWebhook(getDb(), cipherFromEnv(env), actor, input);
      logger.info("webhooks.created", { webhookId: made.id, actorId: actor.id, scope: scope.kind });
      refresh();
      return { status: "success", id: made.id, secret: made.secret };
    }
    await adminUpdateWebhook(getDb(), cipherFromEnv(env), actor, idSchema.parse(id), input);
  } catch (error) {
    return failure(error);
  }
  refresh();
  return { status: "success" };
}

export async function deleteWebhookAction(id: string): Promise<void> {
  const actor = await adminActor();
  if (!actor) throw new ForbiddenError();
  await adminDeleteWebhook(getDb(), actor, idSchema.parse(id));
  logger.info("webhooks.deleted", { webhookId: id, actorId: actor.id });
  refresh();
}

export async function rollSecretAction(id: string, _prev: WebhookActionState): Promise<WebhookActionState> {
  const actor = await adminActor();
  if (!actor) return FORBIDDEN;
  try {
    const secret = await adminRollWebhookSecret(getDb(), cipherFromEnv(getEnv()), actor, idSchema.parse(id));
    return { status: "success", secret };
  } catch (error) {
    return failure(error);
  }
}

export async function pingWebhookAction(id: string, _prev: WebhookActionState): Promise<WebhookActionState> {
  const actor = await adminActor();
  if (!actor) return FORBIDDEN;
  try {
    await adminPingWebhook({ db: getDb(), enqueue: enqueueDelivery }, actor, idSchema.parse(id));
  } catch (error) {
    if (!(error instanceof WebhookError) && !(error instanceof ForbiddenError))
      logger.error("webhook.ping_failed", { webhookId: id, ...errorSummary(error) });
    return failure(error);
  }
  refresh();
  return { status: "success" };
}

export async function redeliverAction(deliveryId: string): Promise<void> {
  const actor = await adminActor();
  if (!actor) throw new ForbiddenError();
  await adminRedeliver({ db: getDb(), enqueue: enqueueDelivery }, actor, idSchema.parse(deliveryId));
  refresh();
}
