CREATE TYPE "public"."ooo_reason" AS ENUM('unspecified', 'vacation', 'travel', 'sick', 'public_holiday');--> statement-breakpoint
CREATE TYPE "public"."reassignment_kind" AS ENUM('manual', 'automatic', 'member_removed');--> statement-breakpoint
CREATE TABLE "holiday_setting" (
	"user_id" text PRIMARY KEY NOT NULL,
	"country_code" text NOT NULL,
	"disabled_dates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "out_of_office" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"reason" "ooo_reason" DEFAULT 'unspecified' NOT NULL,
	"notes" text,
	"forward_to_user_id" text,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "out_of_office_order" CHECK ("out_of_office"."end_at" > "out_of_office"."start_at"),
	CONSTRAINT "out_of_office_not_self" CHECK ("out_of_office"."forward_to_user_id" IS NULL OR "out_of_office"."forward_to_user_id" <> "out_of_office"."user_id")
);
--> statement-breakpoint
CREATE TABLE "booking_reassignment" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"from_user_id" text,
	"to_user_id" text,
	"actor_id" text,
	"kind" "reassignment_kind" NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "reschedule_with_same_host" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "holiday_setting" ADD CONSTRAINT "holiday_setting_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_forward_to_user_id_user_id_fk" FOREIGN KEY ("forward_to_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_from_user_id_user_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_to_user_id_user_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "out_of_office_user_start_idx" ON "out_of_office" USING btree ("user_id","start_at");--> statement-breakpoint
CREATE INDEX "booking_reassignment_booking_idx" ON "booking_reassignment" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "booking_reassignment_to_idx" ON "booking_reassignment" USING btree ("to_user_id","created_at");