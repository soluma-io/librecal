-- Custom domains (ADR-0023, Stage 7): the TXT record's token a custom domain is proven with, the last
-- lookup of it, and since when it has waited for verification. All empty for existing hosts, which
-- keep serving as they did.
ALTER TABLE "organization_domain" ADD COLUMN "verification_token" text;--> statement-breakpoint
ALTER TABLE "organization_domain" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_domain" ADD COLUMN "check_result" text;--> statement-breakpoint
ALTER TABLE "organization_domain" ADD COLUMN "failing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_domain" ADD COLUMN "pending_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_domain" ADD CONSTRAINT "organization_domain_check_result" CHECK ("organization_domain"."check_result" IN ('ok', 'missing', 'mismatch', 'error'));