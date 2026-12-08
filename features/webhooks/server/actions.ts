"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { requestAuditSource } from "@/features/audit/server/request";
import { isAdmin, sessionActor, type TeamActor } from "@/features/teams/server/actor";
import { type ActionState, fieldErrors } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { errorSummary, logger } from "@/lib/logger";
import { adminPingWebhook } from "./emit";
import { optionsErrorState, optionsFromForm } from "./options";
import {
  adminCreateWebhook,
  adminDeleteWebhook,
  adminRedeliver,
  adminRollWebhookSecret,
  adminUpdateWebhook,
  parseWebhookTarget,
  triggersSchema,
  WebhookError,
} from "./service";
import { checkWebhookUrl } from "./url";

/**
 * Webhook server actions (API-001). Webhooks are an organization integration: every action is for
 * a signed-in admin; the service checks the actor again. `secret` is only set right after creating
 * a webhook or rolling its secret (shown once); `id` is the webhook a create made.
 */
export type WebhookActionState = ActionState & { secret?: string; id?: string };

const FIX_FIELDS = "Please fix the highlighted fields.";
const PICK_SCOPE = "Pick one of the options";
const SCOPE_GONE = "The team, person or event type you picked no longer exists.";

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "That webhook no longer exists.",
  EVENT_TYPE_NOT_FOUND: "That event type no longer exists.",
  LIMIT_REACHED: "You have reached the maximum number of webhooks.",
  NOT_RETRYABLE: "Only failed deliveries can be retried.",
  FORBIDDEN: "Only instance administrators can change these settings.",
};

function failure(error: unknown): WebhookActionState {
  if (error instanceof WebhookError) {
    if (error.code === "SCOPE_NOT_FOUND") return { status: "error", message: SCOPE_GONE, fieldErrors: { scope: SCOPE_GONE } };
    return { status: "error", message: MESSAGES[error.code] };
  }
  throw error;
}

const enqueueDelivery = async (deliveryId: string) => {
  await enqueue("webhookDeliver", { deliveryId });
};

const idSchema = z.string().min(1).max(64);

/** The signed-in admin, with the request's audit source (ADM-010); anyone else gets FORBIDDEN from the service. */
async function actor(): Promise<TeamActor> {
  const user = await requireUser();
  return { ...sessionActor(user), source: await requestAuditSource(user) };
}

function revalidate(): void {
  revalidatePath("/settings/integrations", "layout");
}

const formSchema = z.object({ url: z.string().trim().url("Enter a valid URL").max(2048), triggers: triggersSchema });

/**
 * Creates (`id` null) or saves one webhook. Fields: `url`, `triggers` (repeated), `scope` (a scope
 * token, required), `active` ("true"/"false"; a new webhook is on unless it says "false"); on create
 * also the delivery options (`headerName`/`headerValue`, `payloadTemplate`).
 */
export async function saveWebhookAction(id: string | null, _prev: WebhookActionState, formData: FormData): Promise<WebhookActionState> {
  const who = await actor();
  if (!isAdmin(who)) return failure(new WebhookError("FORBIDDEN"));
  const parsed = formSchema.safeParse({ url: String(formData.get("url") ?? ""), triggers: formData.getAll("triggers").map(String) });
  const scope = parseWebhookTarget(String(formData.get("scope") ?? ""));
  if (!parsed.success || !scope) {
    return { status: "error", message: FIX_FIELDS, fieldErrors: { ...(parsed.success ? {} : fieldErrors(parsed.error)), ...(scope ? {} : { scope: PICK_SCOPE }) } };
  }
  const env = getEnv();
  const checked = await checkWebhookUrl(parsed.data.url, { allowPrivate: env.WEBHOOK_ALLOW_PRIVATE });
  if (!checked.ok) return { status: "error", message: FIX_FIELDS, fieldErrors: { url: checked.message } };
  const active = formData.get("active");
  const cipher = cipherFromEnv(env);
  try {
    if (id === null) {
      const options = optionsFromForm(formData);
      const created = await adminCreateWebhook(getDb(), cipher, who, { url: checked.url, triggers: parsed.data.triggers, scope, active: active !== "false", ...options });
      revalidate();
      return { status: "success", message: "Webhook created. Copy the signing secret now; it won't be shown again.", secret: created.secret, id: created.id };
    }
    await adminUpdateWebhook(getDb(), cipher, who, idSchema.parse(id), {
      url: checked.url,
      triggers: parsed.data.triggers,
      scope,
      ...(active === null ? {} : { active: active !== "false" }),
    });
  } catch (error) {
    return optionsErrorState(error) ?? failure(error);
  }
  revalidate();
  return { status: "success", message: "Saved." };
}

export async function setWebhookOptionsAction(id: string, _prev: WebhookActionState, formData: FormData): Promise<WebhookActionState> {
  const who = await actor();
  try {
    const { headers, payloadTemplate } = optionsFromForm(formData);
    await adminUpdateWebhook(getDb(), cipherFromEnv(getEnv()), who, idSchema.parse(id), { headers, payloadTemplate });
  } catch (error) {
    return optionsErrorState(error) ?? failure(error);
  }
  revalidate();
  return { status: "success", message: "Delivery options saved." };
}

export async function setWebhookActiveAction(id: string, active: boolean): Promise<WebhookActionState> {
  const who = await actor();
  try {
    await adminUpdateWebhook(getDb(), cipherFromEnv(getEnv()), who, idSchema.parse(id), { active: Boolean(active) });
  } catch (error) {
    return failure(error);
  }
  revalidate();
  return { status: "success" };
}

export async function updateTriggersAction(id: string, _prev: WebhookActionState, formData: FormData): Promise<WebhookActionState> {
  const who = await actor();
  const parsed = triggersSchema.safeParse(formData.getAll("triggers").map(String));
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Choose at least one trigger" };
  try {
    await adminUpdateWebhook(getDb(), cipherFromEnv(getEnv()), who, idSchema.parse(id), { triggers: parsed.data });
  } catch (error) {
    return failure(error);
  }
  revalidate();
  return { status: "success", message: "Triggers saved." };
}

/** Deletes one webhook. A refusal comes back as an error state (the page stays and says why). */
export async function deleteWebhookAction(id: string): Promise<WebhookActionState> {
  const who = await actor();
  try {
    await adminDeleteWebhook(getDb(), who, idSchema.parse(id));
  } catch (error) {
    return failure(error);
  }
  revalidate();
  return { status: "success" };
}

export async function rollSecretAction(id: string, _prev: WebhookActionState): Promise<WebhookActionState> {
  const who = await actor();
  try {
    const secret = await adminRollWebhookSecret(getDb(), cipherFromEnv(getEnv()), who, idSchema.parse(id));
    return { status: "success", message: "New secret created. Update your receiver; the old secret no longer works.", secret };
  } catch (error) {
    return failure(error);
  }
}

export async function pingWebhookAction(id: string, _prev: WebhookActionState): Promise<WebhookActionState> {
  const who = await actor();
  try {
    await adminPingWebhook({ db: getDb(), enqueue: enqueueDelivery }, who, idSchema.parse(id));
  } catch (error) {
    if (!(error instanceof WebhookError)) logger.error("webhook.ping_failed", { webhookId: id, ...errorSummary(error) });
    return failure(error);
  }
  revalidate();
  return { status: "success", message: "Test ping queued. Refresh to see the result in the delivery log." };
}

/** Queues a failed delivery again. A refusal comes back as an error state, like `deleteWebhookAction`. */
export async function redeliverAction(deliveryId: string): Promise<WebhookActionState> {
  const who = await actor();
  try {
    await adminRedeliver({ db: getDb(), enqueue: enqueueDelivery }, who, idSchema.parse(deliveryId));
  } catch (error) {
    return failure(error);
  }
  revalidate();
  return { status: "success" };
}
