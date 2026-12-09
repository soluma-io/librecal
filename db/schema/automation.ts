import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { routingForm, type RoutingCondition } from "./routing";
import { eventType } from "./scheduling";
import { team } from "./teams";
import { tenantTable } from "./organization";

/** M3 automation: email workflows (NTF-005/006) and webhooks (API-001…005). */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const workflowTrigger = pgEnum("workflow_trigger", [
  "booking_created",
  "booking_cancelled",
  "booking_rescheduled",
  "before_start",
  "after_end",
  "booking_requested",
  "booking_rejected",
  "no_show_updated",
  "booking_reassigned",
  "form_submitted",
  "form_submitted_no_booking",
]);
export const workflowRecipient = pgEnum("workflow_recipient", ["host", "attendees", "address"]);

/**
 * One email step per workflow, attached to one event type. Timed triggers use `offsetMinutes`
 * (before start / after end). Reminders are scheduled as delayed jobs that re-check the booking
 * when they fire, so reschedules and cancellations need no bookkeeping here.
 */
export const workflow = tenantTable(
  "workflow",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Exactly one of: an event type, or a team (then it applies to all its event types, NTF-007). */
    eventTypeId: text("event_type_id").references(() => eventType.id, { onDelete: "cascade" }),
    teamId: text("team_id").references(() => team.id, { onDelete: "cascade" }),
    /** Form-triggered workflows hang off a routing form instead of an event type. */
    routingFormId: text("routing_form_id").references(() => routingForm.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    trigger: workflowTrigger("trigger").notNull(),
    offsetMinutes: integer("offset_minutes").notNull().default(0),
    /** @deprecated mirror of the first email step; dropped in Task 53 */
    recipient: workflowRecipient("recipient").notNull(),
    /** Fixed recipient when `recipient` = address. */
    /** @deprecated mirror of the first email step; dropped in Task 53 */
    address: text("address"),
    /** @deprecated mirror of the first email step; dropped in Task 53 */
    subject: text("subject").notNull(),
    /** @deprecated mirror of the first email step; dropped in Task 53 */
    body: text("body").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** The 24-hour reminder every new event type gets (NTF-006). */
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("workflow_event_type_idx").on(t.eventTypeId),
    index("workflow_team_idx").on(t.teamId),
    index("workflow_routing_form_idx").on(t.routingFormId),
    check("workflow_scope", sql`num_nonnulls(${t.eventTypeId}, ${t.teamId}, ${t.routingFormId}) = 1`),
    check(
      "workflow_trigger_scope",
      sql`CASE WHEN ${t.trigger}::text IN ('form_submitted','form_submitted_no_booking') THEN ${t.eventTypeId} IS NULL ELSE ${t.routingFormId} IS NULL END`,
    ),
    check("workflow_offset_range", sql`${t.offsetMinutes} BETWEEN 0 AND 43200`),
    check("workflow_address_needed", sql`${t.recipient} <> 'address' OR ${t.address} IS NOT NULL`),
  ],
);

export const workflowStepKind = pgEnum("workflow_step_kind", ["email", "sms", "webhook", "delay", "filter"]);

export type WorkflowStepConfig =
  | { recipient: "host" | "attendees" | "address"; address: string | null; subject: string; body: string; senderName?: string | null; attachIcs?: boolean }
  | { recipient: "attendees" | "number"; number: string | null; phoneQuestionKey: string | null; body: string }
  | { url: string; sealedSecret: string }
  | { minutes: number }
  | { match: "all" | "any"; conditions: RoutingCondition[] };

/** One step of a workflow, run in `position` order, each as its own job. */
export const workflowStep = tenantTable(
  "workflow_step",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflow.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: workflowStepKind("kind").notNull(),
    config: jsonb("config").$type<WorkflowStepConfig>().notNull().default({} as WorkflowStepConfig),
  },
  (t) => [
    uniqueIndex("workflow_step_position_idx").on(t.workflowId, t.position),
    check("workflow_step_position_range", sql`${t.position} BETWEEN 0 AND 19`),
  ],
);

/** Phone numbers (E.164) that replied STOP or were opted out by the provider. */
export const smsOptOut = pgTable("sms_opt_out", {
  phone: text("phone").primaryKey(),
  /** "inbound" or "provider". */
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const webhookDeliveryStatus = pgEnum("webhook_delivery_status", ["pending", "success", "failed"]);

/**
 * Webhook subscriptions (API-001). Scope: a team (`teamId`: all of the team's event types, managed
 * by its admins; `ownerUserId` is then the creator), one event type (`eventTypeId`), or else every
 * personal event type of the owner.
 */
export const webhook = tenantTable(
  "webhook",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    eventTypeId: text("event_type_id").references(() => eventType.id, { onDelete: "cascade" }),
    teamId: text("team_id").references(() => team.id, { onDelete: "cascade" }),
    /** Covers every booking on the server; made and managed by admins. */
    instanceWide: boolean("instance_wide").notNull().default(false),
    url: text("url").notNull(),
    /** HMAC secret, AES-256-GCM encrypted with the row id as AAD (API-002). */
    encryptedSecret: text("encrypted_secret").notNull(),
    triggers: text("triggers").array().notNull(),
    active: boolean("active").notNull().default(true),
    payloadVersion: integer("payload_version").notNull().default(1),
    /** AES-GCM sealed JSON Record<string, string> of custom headers, webhook id as AAD. */
    customHeadersSealed: text("custom_headers_sealed"),
    payloadTemplate: text("payload_template"),
    ...timestamps,
  },
  (t) => [
    index("webhook_owner_idx").on(t.ownerUserId),
    index("webhook_team_idx").on(t.teamId),
    check(
      "webhook_one_scope",
      sql`(${t.instanceWide}::int + (${t.teamId} IS NOT NULL)::int + (${t.eventTypeId} IS NOT NULL)::int) <= 1`,
    ),
    check("webhook_payload_template_length", sql`${t.payloadTemplate} IS NULL OR length(${t.payloadTemplate}) <= 10000`),
  ],
);

/** Delivery log (API-003): one row per event and subscription, updated on every attempt. */
export const webhookDelivery = tenantTable(
  "webhook_delivery",
  {
    id: text("id").primaryKey(),
    webhookId: text("webhook_id")
      .notNull()
      .references(() => webhook.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    payload: jsonb("payload").notNull(),
    status: webhookDeliveryStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    responseStatus: integer("response_status"),
    latencyMs: integer("latency_ms"),
    error: text("error"),
    ...timestamps,
  },
  (t) => [index("webhook_delivery_webhook_created_idx").on(t.webhookId, t.createdAt)],
);

/** Used ALTCHA solutions (ADM-007): one row per challenge signature until it expires. */
export const captchaSolution = pgTable(
  "captcha_solution",
  {
    signature: text("signature").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("captcha_solution_expires_idx").on(t.expiresAt)],
);
