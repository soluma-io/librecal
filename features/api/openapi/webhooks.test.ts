import { describe, expect, it } from "vitest";
import { assertValidDocument, buildOpenApi } from "@/lib/api/openapi";
import { createWebhookBody, deliveryResponse, fragment, patchWebhookBody, webhookResponse, workflowResponse } from "./webhooks";

describe("webhooks, routing forms and workflows OpenAPI fragment", () => {
  it("builds into a valid document with every route", () => {
    const doc = buildOpenApi([fragment], { version: "0.9.0", serverUrl: "https://cal.test" });
    expect(assertValidDocument(doc)).toEqual([]);
    expect(Object.keys((doc as { paths: object }).paths)).toEqual([
      "/api/v1/webhooks",
      "/api/v1/webhooks/{id}",
      "/api/v1/webhooks/{id}/deliveries",
      "/api/v1/webhooks/{id}/deliveries/{deliveryId}/redeliver",
      "/api/v1/webhooks/{id}/ping",
      "/api/v1/routing-forms",
      "/api/v1/routing-forms/{id}",
      "/api/v1/routing-forms/{id}/responses",
      "/api/v1/workflows",
    ]);
  });

  it("refuses a url on PATCH and describes a webhook without header values", () => {
    expect(patchWebhookBody.safeParse({ url: "https://x.example.com" }).success).toBe(false);
    expect(patchWebhookBody.safeParse({ headers: null, payloadTemplate: null, active: false }).success).toBe(true);
    expect(createWebhookBody.safeParse({ url: "https://x.example.com", triggers: ["BOOKING_CREATED"] }).success).toBe(true);
    const hook = { id: "w1", url: "https://x.example.com", teamId: null, eventTypeId: null, triggers: ["PING"], active: true, headerNames: ["X-Key"], payloadTemplate: null, createdAt: "2026-10-01T08:00:00.000Z" };
    expect(webhookResponse.safeParse(hook).success).toBe(true);
    expect(deliveryResponse.safeParse({ id: "d1", trigger: "PING", status: "pending", attempts: 0, responseStatus: null, latencyMs: null, error: null, createdAt: "2026-10-01T08:00:00.000Z", updatedAt: "2026-10-01T08:00:00.000Z" }).success).toBe(true);
    expect(JSON.stringify(workflowResponse.shape)).not.toContain("sealedSecret");
  });
});
