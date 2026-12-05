CREATE TYPE "public"."workflow_step_kind" AS ENUM('email', 'sms', 'webhook', 'delay', 'filter');--> statement-breakpoint
ALTER TYPE "public"."workflow_trigger" ADD VALUE 'booking_requested';--> statement-breakpoint
ALTER TYPE "public"."workflow_trigger" ADD VALUE 'booking_rejected';--> statement-breakpoint
ALTER TYPE "public"."workflow_trigger" ADD VALUE 'no_show_updated';--> statement-breakpoint
ALTER TYPE "public"."workflow_trigger" ADD VALUE 'booking_reassigned';--> statement-breakpoint
ALTER TYPE "public"."workflow_trigger" ADD VALUE 'form_submitted';--> statement-breakpoint
ALTER TYPE "public"."workflow_trigger" ADD VALUE 'form_submitted_no_booking';--> statement-breakpoint
CREATE TABLE "sms_opt_out" (
	"phone" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_step" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"position" integer NOT NULL,
	"kind" "workflow_step_kind" NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "workflow_step_position_range" CHECK ("workflow_step"."position" BETWEEN 0 AND 19)
);
--> statement-breakpoint
INSERT INTO "workflow_step" ("id", "workflow_id", "position", "kind", "config")
SELECT 'wfs_' || "id", "id", 0, 'email',
       jsonb_build_object('recipient', "recipient", 'address', "address", 'subject', "subject", 'body', "body")
FROM "workflow";--> statement-breakpoint
ALTER TABLE "workflow" DROP CONSTRAINT "workflow_scope";--> statement-breakpoint
ALTER TABLE "webhook" ADD COLUMN "custom_headers_sealed" text;--> statement-breakpoint
ALTER TABLE "webhook" ADD COLUMN "payload_template" text;--> statement-breakpoint
ALTER TABLE "workflow" ADD COLUMN "routing_form_id" text;--> statement-breakpoint
ALTER TABLE "workflow_step" ADD CONSTRAINT "workflow_step_workflow_id_workflow_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflow"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_step_position_idx" ON "workflow_step" USING btree ("workflow_id","position");--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_routing_form_id_routing_form_id_fk" FOREIGN KEY ("routing_form_id") REFERENCES "public"."routing_form"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workflow_routing_form_idx" ON "workflow" USING btree ("routing_form_id");--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_payload_template_length" CHECK ("webhook"."payload_template" IS NULL OR length("webhook"."payload_template") <= 10000);--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_trigger_scope" CHECK (CASE WHEN "workflow"."trigger"::text IN ('form_submitted','form_submitted_no_booking') THEN "workflow"."event_type_id" IS NULL ELSE "workflow"."routing_form_id" IS NULL END);--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_scope" CHECK (num_nonnulls("workflow"."event_type_id", "workflow"."team_id", "workflow"."routing_form_id") = 1);