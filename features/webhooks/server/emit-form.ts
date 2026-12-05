import { and, arrayContains, eq, isNull } from "drizzle-orm";
import { routingForm, routingFormResponse, webhook } from "@/db/schema";
import { logger } from "@/lib/logger";
import { formSubmittedPayloadSchema, type WebhookTrigger } from "../payload";
import { queueDeliveries, type EmitDeps } from "./emit";

/**
 * Routing form triggers (API-001, RTE-005, API-014). A personal form notifies its owner's
 * personal webhooks that subscribe to the trigger and are not scoped to one event type; a team
 * form notifies the team's webhooks. Deliveries are keyed by the response id, so a retry never
 * duplicates them.
 */

async function emitForResponse(deps: EmitDeps, responseId: string, triggers: readonly { trigger: WebhookTrigger; key: string }[]): Promise<number> {
  const [row] = await deps.db
    .select({ form: routingForm, response: routingFormResponse })
    .from(routingFormResponse)
    .innerJoin(routingForm, eq(routingForm.id, routingFormResponse.formId))
    .where(eq(routingFormResponse.id, responseId));
  if (!row) {
    logger.warn("webhook.emit_missing_response", { responseId });
    return 0;
  }
  const { form, response } = row;
  const scope = form.teamId ? eq(webhook.teamId, form.teamId) : and(eq(webhook.ownerUserId, form.ownerUserId), isNull(webhook.teamId), isNull(webhook.eventTypeId));
  const payload = formSubmittedPayloadSchema.parse({
    form: { id: form.id, name: form.name },
    response: {
      id: response.id,
      answers: response.answers,
      matchedRuleId: response.matchedRuleId ?? null,
      action: response.action,
      submittedAt: response.createdAt.toISOString(),
    },
  });
  let count = 0;
  for (const { trigger, key } of triggers) {
    const subscriptions = await deps.db
      .select({ id: webhook.id })
      .from(webhook)
      .where(and(eq(webhook.active, true), arrayContains(webhook.triggers, [trigger]), scope));
    if (subscriptions.length === 0) continue;
    const rows = await queueDeliveries(deps, subscriptions, trigger, payload, key);
    logger.info("webhook.emitted", { responseId, trigger, count: rows.length });
    count += rows.length;
  }
  return count;
}

/** FORM_SUBMITTED, plus ROUTING_FORM_FALLBACK_HIT when no rule matched (same payload and scope). */
export async function emitFormSubmitted(deps: EmitDeps, responseId: string): Promise<number> {
  const [row] = await deps.db.select({ matchedRuleId: routingFormResponse.matchedRuleId }).from(routingFormResponse).where(eq(routingFormResponse.id, responseId));
  const triggers: { trigger: WebhookTrigger; key: string }[] = [{ trigger: "FORM_SUBMITTED", key: `form:${responseId}` }];
  if (row && row.matchedRuleId === null) triggers.push({ trigger: "ROUTING_FORM_FALLBACK_HIT", key: `form:${responseId}:fallback` });
  return emitForResponse(deps, responseId, triggers);
}

/** FORM_SUBMITTED_NO_EVENT: the visitor was routed to an event type but never booked (API-014). */
export function emitFormNoBooking(deps: EmitDeps, responseId: string): Promise<number> {
  return emitForResponse(deps, responseId, [{ trigger: "FORM_SUBMITTED_NO_EVENT", key: `form:${responseId}:no-event` }]);
}
