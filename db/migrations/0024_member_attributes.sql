CREATE TYPE "public"."attribute_type" AS ENUM('text', 'number', 'single_select', 'multi_select');--> statement-breakpoint
CREATE TABLE "attribute" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"type" "attribute_type" NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attribute_slug_format" CHECK ("attribute"."slug" ~ '^[a-z][a-z0-9_]{0,39}$')
);
--> statement-breakpoint
CREATE TABLE "attribute_option" (
	"id" text PRIMARY KEY NOT NULL,
	"attribute_id" text NOT NULL,
	"value" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "attribute_option_value_length" CHECK (char_length("attribute_option"."value") <= 100)
);
--> statement-breakpoint
CREATE TABLE "member_attribute" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"attribute_id" text NOT NULL,
	"option_id" text,
	"value" text,
	"weight" integer,
	CONSTRAINT "member_attribute_one_value" CHECK (num_nonnulls("member_attribute"."option_id", "member_attribute"."value") = 1),
	CONSTRAINT "member_attribute_weight_range" CHECK ("member_attribute"."weight" IS NULL OR "member_attribute"."weight" BETWEEN 1 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD COLUMN "routed_hosts" jsonb;--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD COLUMN "used_host_fallback" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD COLUMN "queue_key" text;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "assignee_filter" jsonb;--> statement-breakpoint
ALTER TABLE "attribute" ADD CONSTRAINT "attribute_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_option" ADD CONSTRAINT "attribute_option_attribute_id_attribute_id_fk" FOREIGN KEY ("attribute_id") REFERENCES "public"."attribute"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_attribute_id_attribute_id_fk" FOREIGN KEY ("attribute_id") REFERENCES "public"."attribute"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_option_id_attribute_option_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."attribute_option"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_membership_fk" FOREIGN KEY ("team_id","user_id") REFERENCES "public"."membership"("team_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attribute_team_slug_idx" ON "attribute" USING btree ("team_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "attribute_option_value_idx" ON "attribute_option" USING btree ("attribute_id",lower("value"));--> statement-breakpoint
CREATE UNIQUE INDEX "member_attribute_option_idx" ON "member_attribute" USING btree ("attribute_id","user_id","option_id") WHERE "member_attribute"."option_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "member_attribute_value_idx" ON "member_attribute" USING btree ("attribute_id","user_id") WHERE "member_attribute"."option_id" IS NULL;--> statement-breakpoint
CREATE INDEX "member_attribute_team_user_idx" ON "member_attribute" USING btree ("team_id","user_id");--> statement-breakpoint
CREATE INDEX "routing_form_response_queue_idx" ON "routing_form_response" USING btree ("queue_key") WHERE "routing_form_response"."queue_key" IS NOT NULL;