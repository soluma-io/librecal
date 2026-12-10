-- Sign-in and mail per organization (ADR-0023, Stage 4). An organization's OpenID Connect provider
-- becomes a row (the `default` organization keeps the OIDC_* variables while it has none), and an
-- organization may send through its own mail server. Both hold a sealed secret. The SAML plugin's
-- own organization column is never used: it is cleared and must stay null.
CREATE TABLE "oidc_provider" (
	"issuer" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_sealed" text NOT NULL,
	"name" text DEFAULT 'Single sign-on' NOT NULL,
	"scopes" text[] DEFAULT ARRAY['openid', 'email', 'profile'] NOT NULL,
	"required_org_claim" text,
	"oidc_only" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL,
	CONSTRAINT "oidc_provider_pkey" PRIMARY KEY("organization_id")
);
--> statement-breakpoint
ALTER TABLE "oidc_provider" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "smtp_override" (
	"settings_sealed" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL,
	CONSTRAINT "smtp_override_pkey" PRIMARY KEY("organization_id")
);
--> statement-breakpoint
ALTER TABLE "smtp_override" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "oidc_provider" ADD CONSTRAINT "oidc_provider_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "smtp_override" ADD CONSTRAINT "smtp_override_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
UPDATE "sso_provider" SET "sso_organization_id" = NULL WHERE "sso_organization_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "sso_provider" ADD CONSTRAINT "sso_provider_sso_organization_id_unused" CHECK ("sso_provider"."sso_organization_id" IS NULL);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "oidc_provider" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "smtp_override" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));