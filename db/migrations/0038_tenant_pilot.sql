CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
-- Every row of a server that has not been split belongs to this organization.
INSERT INTO "organization" ("id", "name", "slug") VALUES ('default', 'Default', 'default');
--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_email_unique";
--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_username_unique";
--> statement-breakpoint
ALTER TABLE "team" DROP CONSTRAINT "team_slug_unique";
--> statement-breakpoint
DROP INDEX IF EXISTS "user_email_lower_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "user_username_lower_idx";
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
-- Case-insensitive uniqueness, now per organization (was server-wide, migration 0001).
CREATE UNIQUE INDEX "user_organization_email_lower_idx" ON "user" ("organization_id", lower("email"));
--> statement-breakpoint
CREATE UNIQUE INDEX "user_organization_username_lower_idx" ON "user" ("organization_id", lower("username"));
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_email_key" UNIQUE("organization_id","email");
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_username_key" UNIQUE("organization_id","username");
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_organization_slug_key" UNIQUE("organization_id","slug");
--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_event_type_organization_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_organizer_organization_fk" FOREIGN KEY ("organization_id","organizer_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_owner_organization_fk" FOREIGN KEY ("organization_id","owner_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_team_organization_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "team" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booking" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "user" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "team" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booking" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
ALTER TABLE "organization" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_parent_organization_fk" FOREIGN KEY ("organization_id","parent_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "organization" AS PERMISSIVE FOR ALL TO public USING ("id" = current_setting('app.organization_id', true)) WITH CHECK ("id" = current_setting('app.organization_id', true));
