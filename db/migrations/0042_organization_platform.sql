-- The hosted service's account of each organization (ADR-0023, Stage 5): its status, plan and the limits
-- the plan sets. Existing organizations become `active` with no limits, so nothing changes for them.
ALTER TABLE "organization" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "status_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "plan" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "seat_limit" integer;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "sms_daily_limit" integer;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "custom_domains" boolean;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "reported_seats" integer;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_status" CHECK ("organization"."status" IN ('active', 'suspended', 'cancelled'));--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_limits" CHECK ("organization"."seat_limit" >= 0 AND "organization"."sms_daily_limit" >= 0);