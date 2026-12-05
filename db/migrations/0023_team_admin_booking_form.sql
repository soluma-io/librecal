ALTER TYPE "public"."question_type" ADD VALUE 'address';--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'multi_email';--> statement-breakpoint
CREATE TABLE "team_invite_link" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"encrypted_token" text NOT NULL,
	"role" "team_role" DEFAULT 'member' NOT NULL,
	"created_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"max_uses" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_invite_link_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "team_invite_link_role" CHECK ("team_invite_link"."role" <> 'owner'),
	CONSTRAINT "team_invite_link_uses" CHECK ("team_invite_link"."uses" >= 0 AND ("team_invite_link"."max_uses" IS NULL OR "team_invite_link"."max_uses" BETWEEN 1 AND 1000))
);
--> statement-breakpoint
CREATE TABLE "booker_email_code" (
	"id" text PRIMARY KEY NOT NULL,
	"event_type_id" text NOT NULL,
	"email" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "is_private" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "attendee" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "attendee" ADD COLUMN "last_name" text;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "email_domain_rule" jsonb;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "requires_booker_email_verification" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "hide_organizer_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "reschedule_cutoff_minutes" integer;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "split_name" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "managed_slug_takeover" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_type_question" ADD COLUMN "condition" jsonb;--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD CONSTRAINT "team_invite_link_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD CONSTRAINT "team_invite_link_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booker_email_code" ADD CONSTRAINT "booker_email_code_event_type_id_event_type_id_fk" FOREIGN KEY ("event_type_id") REFERENCES "public"."event_type"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_invite_link_team_idx" ON "team_invite_link" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "booker_email_code_lookup_idx" ON "booker_email_code" USING btree ("event_type_id","email","created_at");--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_reschedule_cutoff_range" CHECK ("event_type"."reschedule_cutoff_minutes" IS NULL OR "event_type"."reschedule_cutoff_minutes" BETWEEN 1 AND 43200);