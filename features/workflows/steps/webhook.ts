import type { WorkflowStepConfig } from "@/db/schema/automation";
import { buildBookingPayload, formSubmittedPayloadSchema } from "@/features/webhooks/payload";
import { openSecret } from "@/features/webhooks/server/scoped";
import { DELIVERY_HEADER, EVENT_HEADER, SIGNATURE_HEADER, signatureHeader, WEBHOOK_USER_AGENT } from "@/features/webhooks/signature";
import { createSafeFetch } from "@/lib/integrations/safe-fetch";
import { IntegrationError } from "@/lib/integrations/errors";
import { logger } from "@/lib/logger";
import type { StepRunner, StepSubject } from "./types";

type WebhookConfig = Extract<WorkflowStepConfig, { url: string }>;

function payloadFor(subject: StepSubject) {
  if (subject.kind === "booking") return buildBookingPayload(subject.details);
  const { form, response } = subject;
  return formSubmittedPayloadSchema.parse({
    form: { id: form.id, name: form.name },
    response: { id: response.id, answers: response.answers, matchedRuleId: response.matchedRuleId ?? null, action: response.action, submittedAt: response.createdAt.toISOString() },
  });
}

/**
 * POSTs the event to the step's URL, signed like a webhook subscription (API-002) with the step's
 * own secret. A non-2xx answer throws, so the job retries; the chain moves on only after a 2xx.
 */
export const runWebhookStep: StepRunner = async (step, subject, run, deps) => {
  const config = step.config as WebhookConfig;
  if (!deps.cipher) {
    logger.warn("workflow.webhook_unavailable", { jobId: run.jobId });
    return { next: "now" };
  }
  const now = deps.now ?? Date.now;
  const body = JSON.stringify({
    version: 1,
    id: run.jobId,
    trigger: run.workflow.trigger,
    workflowId: run.workflow.id,
    createdAt: new Date(now()).toISOString(),
    payload: payloadFor(subject),
  });
  const headers = new Headers({ "content-type": "application/json", "user-agent": WEBHOOK_USER_AGENT });
  headers.set(EVENT_HEADER, run.workflow.trigger);
  headers.set(DELIVERY_HEADER, run.jobId);
  headers.set(SIGNATURE_HEADER, signatureHeader(openSecret(deps.cipher, step.id, config.sealedSecret), Math.floor(now() / 1000), body));
  const doFetch = deps.fetch ?? createSafeFetch({ allowPrivate: deps.allowPrivate ?? false });
  let response: Response;
  try {
    response = await doFetch(config.url, { method: "POST", headers, body });
  } catch (error) {
    // A blocked address will not get better; everything else is worth a retry.
    if (error instanceof IntegrationError && error.kind === "invalid") {
      logger.warn("workflow.webhook_refused", { jobId: run.jobId });
      return { next: "stop", reason: "webhook_refused" };
    }
    throw error;
  }
  await response.body?.cancel().catch(() => undefined);
  if (!response.ok) throw new Error(`workflow webhook answered ${response.status}`);
  return { next: "now" };
};
