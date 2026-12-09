-- Requests to organizations (ADR-0023, Stage 2). The host of a request names its organization
-- (organization_domain), and an account belongs to one organization: the same address, username
-- or team slug may exist once in each. The settings singletons get one row per organization.
-- Every existing row is in `default`, so no key that held before can clash now.
CREATE TABLE "organization_domain" (
	"host" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"kind" text DEFAULT 'subdomain' NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_domain_kind" CHECK ("organization_domain"."kind" IN ('subdomain', 'custom')),
	CONSTRAINT "organization_domain_host" CHECK ("organization_domain"."host" = lower("organization_domain"."host") AND "organization_domain"."host" !~ '[:/]')
);
--> statement-breakpoint
ALTER TABLE "rate_limit" DROP CONSTRAINT "rate_limit_key_unique";--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_email_unique";--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_username_unique";--> statement-breakpoint
ALTER TABLE "team" DROP CONSTRAINT "team_slug_unique";--> statement-breakpoint
ALTER TABLE "sso_provider" DROP CONSTRAINT "sso_provider_provider_id_unique";--> statement-breakpoint
DROP INDEX "instance_invitation_email_idx";--> statement-breakpoint
DROP INDEX "blocklist_entry_kind_value_uq";--> statement-breakpoint
DROP INDEX "delegation_credential_provider_domain_uq";--> statement-breakpoint
ALTER TABLE "instance_asset" DROP CONSTRAINT "instance_asset_pkey";--> statement-breakpoint
ALTER TABLE "instance_settings" DROP CONSTRAINT "instance_settings_pkey";--> statement-breakpoint
ALTER TABLE "payment_settings" DROP CONSTRAINT "payment_settings_pkey";--> statement-breakpoint
ALTER TABLE "instance_asset" ADD CONSTRAINT "instance_asset_pkey" PRIMARY KEY("organization_id","kind");--> statement-breakpoint
ALTER TABLE "instance_settings" ADD CONSTRAINT "instance_settings_pkey" PRIMARY KEY("organization_id","id");--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_pkey" PRIMARY KEY("organization_id","id");--> statement-breakpoint
ALTER TABLE "organization_domain" ADD CONSTRAINT "organization_domain_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_domain_one_primary_idx" ON "organization_domain" USING btree ("organization_id") WHERE "organization_domain"."is_primary";--> statement-breakpoint
CREATE INDEX "organization_domain_organization_idx" ON "organization_domain" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "instance_invitation_email_idx" ON "instance_invitation" USING btree ("organization_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "blocklist_entry_kind_value_uq" ON "blocklist_entry" USING btree ("organization_id","kind","value");--> statement-breakpoint
CREATE UNIQUE INDEX "delegation_credential_provider_domain_uq" ON "delegation_credential" USING btree ("organization_id","provider","domain");--> statement-breakpoint
ALTER TABLE "rate_limit" ADD CONSTRAINT "rate_limit_organization_id_key_key" UNIQUE("organization_id","key");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_email_key" UNIQUE("organization_id","email");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_username_key" UNIQUE("organization_id","username");--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_slug_key" UNIQUE("organization_id","slug");--> statement-breakpoint
ALTER TABLE "sso_provider" ADD CONSTRAINT "sso_provider_organization_id_provider_id_key" UNIQUE("organization_id","provider_id");--> statement-breakpoint
-- Case-insensitive sign-in and booking-page lookups (migration 0001), now per organization.
DROP INDEX IF EXISTS "user_email_lower_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "user_username_lower_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "user_email_lower_idx" ON "user" ("organization_id", lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "user_username_lower_idx" ON "user" ("organization_id", lower("username"));
