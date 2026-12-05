import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { routingForm, smsOptOut, webhook, workflow, workflowStep } from "@/db/schema";
import { testDatabase } from "./helpers";
import { world } from "./team-fixtures";

const { db, close } = testDatabase();
afterAll(close);

const base = { ownerUserId: "ada", name: "W", subject: "S", body: "B", recipient: "attendees" as const };

describe("v0.6.0 schema", () => {
  let teamId: string;
  beforeEach(async () => {
    teamId = await world(db);
    await db.insert(routingForm).values({ id: "rf1", ownerUserId: "ada", teamId, name: "Qualify", fallback: { kind: "message", message: "Hi" } });
    await db.insert(workflow).values({ id: "w1", ...base, teamId, trigger: "booking_created" });
  });

  it("refuses a step at position 20 and a repeated position", async () => {
    await expect(db.insert(workflowStep).values({ id: "s20", workflowId: "w1", position: 20, kind: "delay", config: { minutes: 5 } }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "workflow_step_position_range" } });
    await db.insert(workflowStep).values({ id: "s0", workflowId: "w1", position: 0, kind: "delay", config: { minutes: 5 } });
    await expect(db.insert(workflowStep).values({ id: "s0b", workflowId: "w1", position: 0, kind: "delay", config: { minutes: 6 } }))
      .rejects.toMatchObject({ cause: { code: "23505", constraint: "workflow_step_position_idx" } });
  });

  it("deletes a workflow's steps with the workflow", async () => {
    await db.insert(workflowStep).values({ id: "s0", workflowId: "w1", position: 0, kind: "delay", config: { minutes: 5 } });
    await db.delete(workflow).where(eq(workflow.id, "w1"));
    expect(await db.select().from(workflowStep).where(eq(workflowStep.workflowId, "w1"))).toEqual([]);
  });

  it("enforces one scope and a trigger that fits it", async () => {
    await expect(db.insert(workflow).values({ id: "w2", ...base, teamId, routingFormId: "rf1", trigger: "form_submitted" }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "workflow_scope" } });
    await expect(db.insert(workflow).values({ id: "w3", ...base, routingFormId: "rf1", trigger: "booking_created" }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "workflow_trigger_scope" } });
    await db.insert(workflow).values({ id: "w5", ...base, routingFormId: "rf1", trigger: "form_submitted" });
    await db.insert(workflow).values({ id: "w6", ...base, teamId, trigger: "form_submitted_no_booking" });
  });

  it("stores webhook headers and a template up to 10,000 characters", async () => {
    const w = { ownerUserId: "ada", url: "https://example.com/h", encryptedSecret: "x", triggers: ["BOOKING_CREATED"] };
    await db.insert(webhook).values({ id: "h1", ...w, customHeadersSealed: "sealed", payloadTemplate: "a".repeat(10_000) });
    await expect(db.insert(webhook).values({ id: "h2", ...w, payloadTemplate: "a".repeat(10_001) }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "webhook_payload_template_length" } });
  });

  it("keeps one opt-out row per phone", async () => {
    await db.insert(smsOptOut).values({ phone: "+15551234567", source: "inbound" });
    await expect(db.insert(smsOptOut).values({ phone: "+15551234567", source: "provider" })).rejects.toMatchObject({ cause: { code: "23505" } });
  });
});
