ALTER TABLE "event_type" ADD COLUMN "cancellation_reason_required" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "only_first_slot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "default_layout" text;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "week_start" smallint;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "reply_to_email" text;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "hide_calendar_notes" boolean DEFAULT false NOT NULL;