CREATE TYPE "public"."payment_provider" AS ENUM('stripe');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'paid', 'partially_refunded', 'refunded', 'expired', 'failed');--> statement-breakpoint
CREATE TABLE "payment" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"external_id" text,
	"external_payment_id" text,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"refunded_amount" integer DEFAULT 0 NOT NULL,
	"provider_refunded_amount" integer DEFAULT 0 NOT NULL,
	"checkout_url" text,
	"hold_until" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_amount_positive" CHECK ("payment"."amount" > 0),
	CONSTRAINT "payment_refund_range" CHECK ("payment"."refunded_amount" >= 0 AND "payment"."refunded_amount" <= "payment"."amount"),
	CONSTRAINT "payment_provider_refund_range" CHECK ("payment"."provider_refunded_amount" >= 0 AND "payment"."provider_refunded_amount" <= "payment"."amount")
);
--> statement-breakpoint
CREATE TABLE "payment_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"provider" "payment_provider" DEFAULT 'stripe' NOT NULL,
	"secret_key_sealed" text,
	"webhook_secret_sealed" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "payment_settings_singleton" CHECK ("payment_settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "price_amount" integer;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "price_currency" text;--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "refund_policy" jsonb DEFAULT '{"kind":"full"}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_provider_external_idx" ON "payment" USING btree ("provider","external_id");--> statement-breakpoint
CREATE INDEX "payment_booking_idx" ON "payment" USING btree ("booking_id");--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_price_pair" CHECK (("event_type"."price_amount" IS NULL) = ("event_type"."price_currency" IS NULL) AND ("event_type"."price_amount" IS NULL OR "event_type"."price_amount" > 0));