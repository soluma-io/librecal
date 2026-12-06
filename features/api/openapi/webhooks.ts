import { z } from "zod";
import { SUBSCRIBABLE_TRIGGERS } from "@/features/webhooks/payload";
import type { OpenApiFragment } from "@/lib/api/openapi";

/** `/api/v1/webhooks/**`, `/api/v1/routing-forms/**` and `/api/v1/workflows` (API-009). */

const triggers = z.array(z.enum(SUBSCRIBABLE_TRIGGERS)).min(1);
const teamId = z.string().optional().describe("Act on this team's webhooks instead of your own; needs admin rights in the team");
const instant = z.iso.datetime();

const headersField = z.record(z.string(), z.string()).nullable().describe("Custom request headers; values are stored sealed and never returned. null clears them");
const templateField = z.string().nullable().describe("Payload template; null sends the standard envelope");

export const createWebhookBody = z
  .object({
    url: z.string().max(2048).describe("https:// endpoint; it cannot be changed later"),
    triggers,
    eventTypeId: z.string().nullable().optional().describe("Limit a personal webhook to one of your event types"),
    headers: headersField.optional(),
    payloadTemplate: templateField.optional(),
    teamId,
  })
  .strict();

export const patchWebhookBody = z
  .object({ active: z.boolean(), triggers, headers: headersField, payloadTemplate: templateField })
  .partial()
  .strict()
  .describe("Only the keys sent change. The URL cannot be changed: delete the webhook and create a new one");

export const webhookResponse = z.object({
  id: z.string(),
  url: z.string(),
  teamId: z.string().nullable(),
  eventTypeId: z.string().nullable(),
  triggers: z.array(z.string()),
  active: z.boolean(),
  headerNames: z.array(z.string()).describe("The names of the custom headers, never their values"),
  payloadTemplate: z.string().nullable(),
  createdAt: instant,
});
export const createdWebhookResponse = webhookResponse.extend({ secret: z.string().describe("The signing secret; shown once, here only") });

export const deliveryResponse = z.object({
  id: z.string(),
  trigger: z.string(),
  status: z.enum(["pending", "success", "failed"]),
  attempts: z.number().int(),
  responseStatus: z.number().int().nullable(),
  latencyMs: z.number().int().nullable(),
  error: z.string().nullable(),
  createdAt: instant,
  updatedAt: instant,
});
export const queuedDeliveryResponse = z.object({ deliveryId: z.string() });

const cursorQuery = { limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.string().optional().describe("`meta.nextCursor` of the previous page") };
export const deliveriesQuery = z.object({ teamId, ...cursorQuery });

export const routingFormSummary = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  teamId: z.string().nullable(),
  teamName: z.string().nullable(),
  disabled: z.boolean(),
  createdAt: instant,
});
export const routingFormResponse = routingFormSummary.extend({
  fields: z.array(z.record(z.string(), z.unknown())),
  rules: z.array(z.record(z.string(), z.unknown())).describe("Each rule has its conditions, its action and, on team forms, a host filter"),
  fallback: z.record(z.string(), z.unknown()),
});

export const formResponseRow = z.object({
  id: z.string(),
  createdAt: instant,
  answers: z.record(z.string(), z.unknown()),
  trace: z.array(z.record(z.string(), z.unknown())),
  action: z.record(z.string(), z.unknown()),
  matchedRuleId: z.string().nullable().describe("null when the fallback applied"),
  routedHosts: z.array(z.object({ userId: z.string(), weight: z.number().nullable() })).nullable(),
  usedHostFallback: z.boolean(),
  bookingUid: z.string().nullable().describe("The booking this response led to, when there is one"),
});
export const responsesQuery = z.object({
  from: instant.optional().describe("Responses at or after this time"),
  to: instant.optional().describe("Responses before this time"),
  ...cursorQuery,
});

export const workflowsQuery = z
  .object({ eventTypeId: z.string(), teamId: z.string(), routingFormId: z.string() })
  .partial()
  .describe("Send exactly one of the three");
const workflowStep = z.object({
  id: z.string(),
  position: z.number().int(),
  kind: z.enum(["email", "sms", "webhook", "delay", "filter"]),
  config: z.record(z.string(), z.unknown()).describe("A webhook step shows its url only, never its signing secret"),
});
export const workflowResponse = z.object({
  id: z.string(),
  name: z.string(),
  trigger: z.string(),
  offsetMinutes: z.number().int(),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  eventTypeId: z.string().nullable(),
  teamId: z.string().nullable(),
  routingFormId: z.string().nullable(),
  createdAt: instant,
  steps: z.array(workflowStep),
});

const idParams = z.object({ id: z.string() });
const readErrors = ["unauthorized", "forbidden", "not_found", "rate_limited"] as const;
const writeErrors = ["unauthorized", "forbidden", "not_found", "validation_failed", "conflict", "rate_limited"] as const;
const teamQuery = z.object({ teamId });

export const fragment: OpenApiFragment = {
  tag: "Webhooks, routing forms and workflows",
  paths: {
    "/api/v1/webhooks": {
      get: { summary: "List webhooks", scope: "webhooks:read", query: teamQuery, response: z.array(webhookResponse), errors: [...readErrors] },
      post: { summary: "Create a webhook", scope: "webhooks:write", body: createWebhookBody, response: createdWebhookResponse, status: 201, errors: [...writeErrors] },
    },
    "/api/v1/webhooks/{id}": {
      get: { summary: "Get a webhook", scope: "webhooks:read", params: idParams, query: teamQuery, response: webhookResponse, errors: [...readErrors] },
      patch: { summary: "Change a webhook", scope: "webhooks:write", params: idParams, query: teamQuery, body: patchWebhookBody, response: webhookResponse, errors: [...writeErrors] },
      delete: { summary: "Delete a webhook", scope: "webhooks:write", params: idParams, query: teamQuery, response: z.null(), errors: [...writeErrors] },
    },
    "/api/v1/webhooks/{id}/deliveries": {
      get: { summary: "List a webhook's deliveries, newest first", scope: "webhooks:read", params: idParams, query: deliveriesQuery, response: z.array(deliveryResponse), errors: [...readErrors, "validation_failed"] },
    },
    "/api/v1/webhooks/{id}/deliveries/{deliveryId}/redeliver": {
      post: {
        summary: "Retry a failed delivery",
        scope: "webhooks:write",
        params: z.object({ id: z.string(), deliveryId: z.string() }),
        query: teamQuery,
        response: queuedDeliveryResponse,
        status: 202,
        errors: [...writeErrors],
      },
    },
    "/api/v1/webhooks/{id}/ping": {
      post: { summary: "Send a test ping", scope: "webhooks:write", params: idParams, query: teamQuery, response: queuedDeliveryResponse, status: 202, errors: [...writeErrors] },
    },
    "/api/v1/routing-forms": {
      get: { summary: "List the routing forms you manage", scope: "routing_forms:read", response: z.array(routingFormSummary), errors: ["unauthorized", "forbidden", "rate_limited"] },
    },
    "/api/v1/routing-forms/{id}": {
      get: { summary: "Get a routing form", scope: "routing_forms:read", params: idParams, response: routingFormResponse, errors: [...readErrors] },
    },
    "/api/v1/routing-forms/{id}/responses": {
      get: { summary: "List a routing form's responses, newest first", scope: "routing_forms:read", params: idParams, query: responsesQuery, response: z.array(formResponseRow), errors: [...readErrors, "validation_failed"] },
    },
    "/api/v1/workflows": {
      get: { summary: "List the workflows of an event type, a team or a routing form", scope: "workflows:read", query: workflowsQuery, response: z.array(workflowResponse), errors: [...readErrors, "validation_failed"] },
    },
  },
};
