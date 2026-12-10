-- Offers (0.34): the offer an organization is sold under picks its base domain and sender. Existing
-- organizations get none (the server's default offer), and keep every host they have.
ALTER TABLE "organization" ADD COLUMN "offer" text;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_offer" CHECK ("organization"."offer" ~ '^[a-z][a-z0-9-]{0,31}$');