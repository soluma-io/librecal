CREATE TYPE "public"."api_connect_status" AS ENUM('pending', 'approved', 'denied');--> statement-breakpoint
CREATE TABLE "api_connect" (
	"id" text PRIMARY KEY NOT NULL,
	"login_token_hash" text NOT NULL,
	"poll_token_hash" text NOT NULL,
	"app_name" text NOT NULL,
	"scopes" text[] NOT NULL,
	"status" "api_connect_status" DEFAULT 'pending' NOT NULL,
	"user_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_key" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"last_used_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_meeting" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"room_id" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_connect" ADD CONSTRAINT "api_connect_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_meeting" ADD CONSTRAINT "api_meeting_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_connect_login_idx" ON "api_connect" USING btree ("login_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "api_connect_poll_idx" ON "api_connect" USING btree ("poll_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "api_key_hash_idx" ON "api_key" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "api_key_user_idx" ON "api_key" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "api_meeting_room_idx" ON "api_meeting" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "api_meeting_user_end_idx" ON "api_meeting" USING btree ("user_id","end_at") WHERE "api_meeting"."cancelled_at" IS NULL;