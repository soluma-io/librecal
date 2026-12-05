CREATE TYPE "public"."rr_basis" AS ENUM('start', 'created');--> statement-breakpoint
CREATE TYPE "public"."rr_ordering" AS ENUM('weighted_load', 'priority_first');--> statement-breakpoint
CREATE TYPE "public"."rr_reset" AS ENUM('rolling', 'day', 'week', 'month');--> statement-breakpoint
CREATE TABLE "event_type_host_group" (
	"id" text PRIMARY KEY NOT NULL,
	"event_type_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_ordering" "rr_ordering" DEFAULT 'weighted_load' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_weights_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_reset" "rr_reset" DEFAULT 'rolling' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_basis" "rr_basis" DEFAULT 'start' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_include_no_shows" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_adjust_new_hosts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "round_robin_max_lead" integer;--> statement-breakpoint
ALTER TABLE "event_type_host" ADD COLUMN "group_id" text;--> statement-breakpoint
ALTER TABLE "event_type_host" ADD COLUMN "added_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type_host_group" ADD CONSTRAINT "event_type_host_group_event_type_id_event_type_id_fk" FOREIGN KEY ("event_type_id") REFERENCES "public"."event_type"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_type_host_group_et_idx" ON "event_type_host_group" USING btree ("event_type_id");--> statement-breakpoint
ALTER TABLE "event_type_host" ADD CONSTRAINT "event_type_host_group_id_event_type_host_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."event_type_host_group"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_host_user_idx" ON "booking_host" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_round_robin_max_lead" CHECK ("event_type"."round_robin_max_lead" IS NULL OR "event_type"."round_robin_max_lead" BETWEEN 1 AND 1000);--> statement-breakpoint
UPDATE "event_type_host" SET "added_at" = 'epoch';
