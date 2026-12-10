-- Settings per organization (ADR-0023, Stage 3). The settings singleton becomes one row per
-- organization, keyed by the organization alone; so does the payment account. The sign-up mode,
-- captcha, embed allow-list and identity-provider-only sign-in become settings, null meaning "the
-- environment variable decides", so a server that never set them behaves as before. Rows keep
-- their data: the table is renamed, not copied.
CREATE TYPE "public"."captcha_mode" AS ENUM('off', 'altcha');--> statement-breakpoint
ALTER TABLE "instance_settings" RENAME TO "organization_settings";--> statement-breakpoint
ALTER TABLE "organization_settings" DROP CONSTRAINT "instance_settings_organization_id_key";--> statement-breakpoint
ALTER TABLE "organization_settings" DROP CONSTRAINT "instance_settings_singleton";--> statement-breakpoint
ALTER TABLE "organization_settings" DROP CONSTRAINT "instance_settings_pkey";--> statement-breakpoint
ALTER TABLE "organization_settings" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_pkey" PRIMARY KEY("organization_id");--> statement-breakpoint
ALTER TABLE "organization_settings" RENAME CONSTRAINT "instance_settings_organization_id_organization_id_fk" TO "organization_settings_organization_id_organization_id_fk";--> statement-breakpoint
ALTER TABLE "organization_settings" RENAME CONSTRAINT "instance_settings_updated_by_user_id_fk" TO "organization_settings_updated_by_user_id_fk";--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "captcha" "captcha_mode";--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "embed_allowed_origins" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "oidc_only" boolean;--> statement-breakpoint
ALTER TABLE "payment_settings" DROP CONSTRAINT "payment_settings_organization_id_key";--> statement-breakpoint
ALTER TABLE "payment_settings" DROP CONSTRAINT "payment_settings_singleton";--> statement-breakpoint
ALTER TABLE "payment_settings" DROP CONSTRAINT "payment_settings_pkey";--> statement-breakpoint
ALTER TABLE "payment_settings" DROP COLUMN "id";--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_pkey" PRIMARY KEY("organization_id");--> statement-breakpoint
-- Server-wide: one client address's hits on public endpoints across every organization.
CREATE TABLE "ip_rate_limit" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL
);
