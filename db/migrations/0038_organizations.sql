-- Many organizations in one server (ADR-0023). Every row that exists now lands in the organization
-- `default`. The app keeps connecting as the owner of the tables, which row-level security does not
-- apply to, so a server with one organization behaves as before.
--
-- ON DELETE SET NULL (column) needs PostgreSQL 15 or later.
DO $$ BEGIN
  IF current_setting('server_version_num')::int < 150000 THEN
    RAISE EXCEPTION 'Meetpad needs PostgreSQL 15 or later (16 recommended); this server runs %', current_setting('server_version');
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
INSERT INTO "organization" ("id", "name", "slug") VALUES ('default', 'Default', 'default');
--> statement-breakpoint
-- The SSO plugin's own, unused organization field moves aside: organization_id is the tenant everywhere.
ALTER TABLE "sso_provider" RENAME COLUMN "organization_id" TO "sso_organization_id";
--> statement-breakpoint
-- A stable default: PostgreSQL evaluates it once here ('default', as nothing is set) and rewrites no table.
ALTER TABLE "account" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "api_meeting" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "app" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "app_request" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "app_usage" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "attendee" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "attribute" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "attribute_option" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "audit_event" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "blocklist_entry" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "booker_email_code" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "booking_host" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "booking_reference" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "calendar_busy_cache" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "connected_calendar" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "credential" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "date_override" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "delegation_credential" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "destination_calendar" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type_duration_option" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type_host" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type_host_group" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type_location" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "event_type_question" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "holiday_setting" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "instance_asset" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "instance_invitation" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "instance_settings" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "login_attempt" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "member_attribute" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "out_of_office" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "payment_settings" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "private_link" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "profile_settings" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "rate_limit" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "routing_form" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "schedule" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "slot_reservation" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "sso_provider" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "team_invitation" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "two_factor" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "verification" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "webhook" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "workflow" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
ALTER TABLE "workflow_step" ADD COLUMN "organization_id" text DEFAULT COALESCE(NULLIF(current_setting('app.organization_id', true), ''), 'default') NOT NULL;
--> statement-breakpoint
-- Each reference between tenant tables is replaced by one that also matches the organization.
ALTER TABLE "account" DROP CONSTRAINT "account_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "session" DROP CONSTRAINT "session_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "session" DROP CONSTRAINT "session_impersonated_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "two_factor" DROP CONSTRAINT "two_factor_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "profile_settings" DROP CONSTRAINT "profile_settings_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "membership" DROP CONSTRAINT "membership_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "membership" DROP CONSTRAINT "membership_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "team_invitation" DROP CONSTRAINT "team_invitation_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "team_invitation" DROP CONSTRAINT "team_invitation_invited_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "team_invite_link" DROP CONSTRAINT "team_invite_link_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "team_invite_link" DROP CONSTRAINT "team_invite_link_created_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "instance_invitation" DROP CONSTRAINT "instance_invitation_invited_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "routing_form" DROP CONSTRAINT "routing_form_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "routing_form" DROP CONSTRAINT "routing_form_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "routing_form_response" DROP CONSTRAINT "routing_form_response_form_id_routing_form_id_fk";
--> statement-breakpoint
ALTER TABLE "attendee" DROP CONSTRAINT "attendee_booking_id_booking_id_fk";
--> statement-breakpoint
ALTER TABLE "booker_email_code" DROP CONSTRAINT "booker_email_code_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "booking" DROP CONSTRAINT "booking_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "booking" DROP CONSTRAINT "booking_organizer_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "booking" DROP CONSTRAINT "booking_routing_form_response_id_routing_form_response_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_host" DROP CONSTRAINT "booking_host_booking_id_booking_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_host" DROP CONSTRAINT "booking_host_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "date_override" DROP CONSTRAINT "date_override_schedule_id_schedule_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type" DROP CONSTRAINT "event_type_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type" DROP CONSTRAINT "event_type_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type" DROP CONSTRAINT "event_type_parent_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type" DROP CONSTRAINT "event_type_schedule_id_schedule_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type" DROP CONSTRAINT "event_type_destination_calendar_id_connected_calendar_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_duration_option" DROP CONSTRAINT "event_type_duration_option_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_host" DROP CONSTRAINT "event_type_host_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_host" DROP CONSTRAINT "event_type_host_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_host" DROP CONSTRAINT "event_type_host_schedule_id_schedule_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_host" DROP CONSTRAINT "event_type_host_group_id_event_type_host_group_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_host_group" DROP CONSTRAINT "event_type_host_group_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_location" DROP CONSTRAINT "event_type_location_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_question" DROP CONSTRAINT "event_type_question_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "private_link" DROP CONSTRAINT "private_link_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "schedule" DROP CONSTRAINT "schedule_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "schedule" DROP CONSTRAINT "schedule_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "schedule_rule" DROP CONSTRAINT "schedule_rule_schedule_id_schedule_id_fk";
--> statement-breakpoint
ALTER TABLE "slot_reservation" DROP CONSTRAINT "slot_reservation_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "slot_reservation" DROP CONSTRAINT "slot_reservation_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_reference" DROP CONSTRAINT "booking_reference_booking_id_booking_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_reference" DROP CONSTRAINT "booking_reference_credential_id_credential_id_fk";
--> statement-breakpoint
ALTER TABLE "calendar_busy_cache" DROP CONSTRAINT "calendar_busy_cache_connected_calendar_id_connected_calendar_id_fk";
--> statement-breakpoint
ALTER TABLE "connected_calendar" DROP CONSTRAINT "connected_calendar_credential_id_credential_id_fk";
--> statement-breakpoint
ALTER TABLE "connected_calendar" DROP CONSTRAINT "connected_calendar_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "credential" DROP CONSTRAINT "credential_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "credential" DROP CONSTRAINT "credential_delegation_credential_id_delegation_credential_id_fk";
--> statement-breakpoint
ALTER TABLE "destination_calendar" DROP CONSTRAINT "destination_calendar_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "destination_calendar" DROP CONSTRAINT "destination_calendar_connected_calendar_id_connected_calendar_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" DROP CONSTRAINT "event_type_conflict_calendar_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" DROP CONSTRAINT "event_type_conflict_calendar_connected_calendar_id_connected_calendar_id_fk";
--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "webhook_delivery" DROP CONSTRAINT "webhook_delivery_webhook_id_webhook_id_fk";
--> statement-breakpoint
ALTER TABLE "workflow" DROP CONSTRAINT "workflow_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "workflow" DROP CONSTRAINT "workflow_event_type_id_event_type_id_fk";
--> statement-breakpoint
ALTER TABLE "workflow" DROP CONSTRAINT "workflow_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "workflow" DROP CONSTRAINT "workflow_routing_form_id_routing_form_id_fk";
--> statement-breakpoint
ALTER TABLE "workflow_step" DROP CONSTRAINT "workflow_step_workflow_id_workflow_id_fk";
--> statement-breakpoint
ALTER TABLE "instance_settings" DROP CONSTRAINT "instance_settings_updated_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "api_idempotency" DROP CONSTRAINT "api_idempotency_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "api_idempotency" DROP CONSTRAINT "api_idempotency_app_id_app_id_fk";
--> statement-breakpoint
ALTER TABLE "api_meeting" DROP CONSTRAINT "api_meeting_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "app" DROP CONSTRAINT "app_created_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "app_request" DROP CONSTRAINT "app_request_app_id_app_id_fk";
--> statement-breakpoint
ALTER TABLE "app_request" DROP CONSTRAINT "app_request_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "app_usage" DROP CONSTRAINT "app_usage_app_id_app_id_fk";
--> statement-breakpoint
ALTER TABLE "app_usage" DROP CONSTRAINT "app_usage_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "holiday_setting" DROP CONSTRAINT "holiday_setting_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "out_of_office" DROP CONSTRAINT "out_of_office_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "out_of_office" DROP CONSTRAINT "out_of_office_forward_to_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "out_of_office" DROP CONSTRAINT "out_of_office_created_by_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_reassignment" DROP CONSTRAINT "booking_reassignment_booking_id_booking_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_reassignment" DROP CONSTRAINT "booking_reassignment_from_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_reassignment" DROP CONSTRAINT "booking_reassignment_to_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "booking_reassignment" DROP CONSTRAINT "booking_reassignment_actor_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "attribute" DROP CONSTRAINT "attribute_team_id_team_id_fk";
--> statement-breakpoint
ALTER TABLE "attribute_option" DROP CONSTRAINT "attribute_option_attribute_id_attribute_id_fk";
--> statement-breakpoint
ALTER TABLE "member_attribute" DROP CONSTRAINT "member_attribute_attribute_id_attribute_id_fk";
--> statement-breakpoint
ALTER TABLE "member_attribute" DROP CONSTRAINT "member_attribute_option_id_attribute_option_id_fk";
--> statement-breakpoint
ALTER TABLE "member_attribute" DROP CONSTRAINT "member_attribute_membership_fk";
--> statement-breakpoint
ALTER TABLE "blocklist_entry" DROP CONSTRAINT "blocklist_entry_created_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "delegation_credential" DROP CONSTRAINT "delegation_credential_created_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "sso_provider" DROP CONSTRAINT "sso_provider_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "payment" DROP CONSTRAINT "payment_booking_id_booking_id_fk";
--> statement-breakpoint
ALTER TABLE "payment_settings" DROP CONSTRAINT "payment_settings_updated_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "rate_limit" ADD CONSTRAINT "rate_limit_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "verification" ADD CONSTRAINT "verification_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "login_attempt" ADD CONSTRAINT "login_attempt_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "profile_settings" ADD CONSTRAINT "profile_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD CONSTRAINT "team_invite_link_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "instance_invitation" ADD CONSTRAINT "instance_invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routing_form" ADD CONSTRAINT "routing_form_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD CONSTRAINT "routing_form_response_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "attendee" ADD CONSTRAINT "attendee_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booker_email_code" ADD CONSTRAINT "booker_email_code_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_host" ADD CONSTRAINT "booking_host_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "date_override" ADD CONSTRAINT "date_override_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_duration_option" ADD CONSTRAINT "event_type_duration_option_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host" ADD CONSTRAINT "event_type_host_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host_group" ADD CONSTRAINT "event_type_host_group_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_location" ADD CONSTRAINT "event_type_location_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_question" ADD CONSTRAINT "event_type_question_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "private_link" ADD CONSTRAINT "private_link_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD CONSTRAINT "schedule_rule_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slot_reservation" ADD CONSTRAINT "slot_reservation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reference" ADD CONSTRAINT "booking_reference_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "calendar_busy_cache" ADD CONSTRAINT "calendar_busy_cache_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connected_calendar" ADD CONSTRAINT "connected_calendar_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "credential" ADD CONSTRAINT "credential_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "destination_calendar" ADD CONSTRAINT "destination_calendar_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" ADD CONSTRAINT "event_type_conflict_calendar_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_step" ADD CONSTRAINT "workflow_step_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "instance_asset" ADD CONSTRAINT "instance_asset_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "instance_settings" ADD CONSTRAINT "instance_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_meeting" ADD CONSTRAINT "api_meeting_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app_request" ADD CONSTRAINT "app_request_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app_usage" ADD CONSTRAINT "app_usage_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "holiday_setting" ADD CONSTRAINT "holiday_setting_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "attribute" ADD CONSTRAINT "attribute_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "attribute_option" ADD CONSTRAINT "attribute_option_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "blocklist_entry" ADD CONSTRAINT "blocklist_entry_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delegation_credential" ADD CONSTRAINT "delegation_credential_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sso_provider" ADD CONSTRAINT "sso_provider_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "rate_limit" ADD CONSTRAINT "rate_limit_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "verification" ADD CONSTRAINT "verification_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "login_attempt" ADD CONSTRAINT "login_attempt_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_organization_id_key" UNIQUE("organization_id","team_id","user_id");
--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD CONSTRAINT "team_invite_link_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "instance_invitation" ADD CONSTRAINT "instance_invitation_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "routing_form" ADD CONSTRAINT "routing_form_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD CONSTRAINT "routing_form_response_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "attendee" ADD CONSTRAINT "attendee_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "booker_email_code" ADD CONSTRAINT "booker_email_code_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "date_override" ADD CONSTRAINT "date_override_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "event_type_host_group" ADD CONSTRAINT "event_type_host_group_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "event_type_location" ADD CONSTRAINT "event_type_location_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "event_type_question" ADD CONSTRAINT "event_type_question_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "private_link" ADD CONSTRAINT "private_link_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD CONSTRAINT "schedule_rule_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "slot_reservation" ADD CONSTRAINT "slot_reservation_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "booking_reference" ADD CONSTRAINT "booking_reference_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "connected_calendar" ADD CONSTRAINT "connected_calendar_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "credential" ADD CONSTRAINT "credential_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "workflow_step" ADD CONSTRAINT "workflow_step_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "instance_settings" ADD CONSTRAINT "instance_settings_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "api_meeting" ADD CONSTRAINT "api_meeting_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "app_request" ADD CONSTRAINT "app_request_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "attribute" ADD CONSTRAINT "attribute_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "attribute_option" ADD CONSTRAINT "attribute_option_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "blocklist_entry" ADD CONSTRAINT "blocklist_entry_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "delegation_credential" ADD CONSTRAINT "delegation_credential_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "sso_provider" ADD CONSTRAINT "sso_provider_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_organization_id_key" UNIQUE("organization_id","id");
--> statement-breakpoint
-- ON DELETE SET NULL clears only the reference, never organization_id.
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_impersonated_by_user_id_fk" FOREIGN KEY ("organization_id","impersonated_by") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "profile_settings" ADD CONSTRAINT "profile_settings_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team_invitation" ADD CONSTRAINT "team_invitation_invited_by_user_id_fk" FOREIGN KEY ("organization_id","invited_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("invited_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD CONSTRAINT "team_invite_link_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "team_invite_link" ADD CONSTRAINT "team_invite_link_created_by_user_id_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "instance_invitation" ADD CONSTRAINT "instance_invitation_invited_by_user_id_fk" FOREIGN KEY ("organization_id","invited_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("invited_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routing_form" ADD CONSTRAINT "routing_form_owner_user_id_user_id_fk" FOREIGN KEY ("organization_id","owner_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routing_form" ADD CONSTRAINT "routing_form_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routing_form_response" ADD CONSTRAINT "routing_form_response_form_id_routing_form_id_fk" FOREIGN KEY ("organization_id","form_id") REFERENCES "public"."routing_form"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "attendee" ADD CONSTRAINT "attendee_booking_id_booking_id_fk" FOREIGN KEY ("organization_id","booking_id") REFERENCES "public"."booking"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booker_email_code" ADD CONSTRAINT "booker_email_code_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_organizer_id_user_id_fk" FOREIGN KEY ("organization_id","organizer_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_routing_form_response_id_routing_form_response_id_fk" FOREIGN KEY ("organization_id","routing_form_response_id") REFERENCES "public"."routing_form_response"("organization_id","id") ON DELETE SET NULL ("routing_form_response_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_host" ADD CONSTRAINT "booking_host_booking_id_booking_id_fk" FOREIGN KEY ("organization_id","booking_id") REFERENCES "public"."booking"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_host" ADD CONSTRAINT "booking_host_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "date_override" ADD CONSTRAINT "date_override_schedule_id_schedule_id_fk" FOREIGN KEY ("organization_id","schedule_id") REFERENCES "public"."schedule"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_owner_user_id_user_id_fk" FOREIGN KEY ("organization_id","owner_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_parent_id_event_type_id_fk" FOREIGN KEY ("organization_id","parent_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_schedule_id_schedule_id_fk" FOREIGN KEY ("organization_id","schedule_id") REFERENCES "public"."schedule"("organization_id","id") ON DELETE SET NULL ("schedule_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type" ADD CONSTRAINT "event_type_destination_calendar_id_connected_calendar_id_fk" FOREIGN KEY ("organization_id","destination_calendar_id") REFERENCES "public"."connected_calendar"("organization_id","id") ON DELETE SET NULL ("destination_calendar_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_duration_option" ADD CONSTRAINT "event_type_duration_option_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host" ADD CONSTRAINT "event_type_host_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host" ADD CONSTRAINT "event_type_host_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host" ADD CONSTRAINT "event_type_host_schedule_id_schedule_id_fk" FOREIGN KEY ("organization_id","schedule_id") REFERENCES "public"."schedule"("organization_id","id") ON DELETE SET NULL ("schedule_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host" ADD CONSTRAINT "event_type_host_group_id_event_type_host_group_id_fk" FOREIGN KEY ("organization_id","group_id") REFERENCES "public"."event_type_host_group"("organization_id","id") ON DELETE SET NULL ("group_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_host_group" ADD CONSTRAINT "event_type_host_group_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_location" ADD CONSTRAINT "event_type_location_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_question" ADD CONSTRAINT "event_type_question_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "private_link" ADD CONSTRAINT "private_link_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule_rule" ADD CONSTRAINT "schedule_rule_schedule_id_schedule_id_fk" FOREIGN KEY ("organization_id","schedule_id") REFERENCES "public"."schedule"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slot_reservation" ADD CONSTRAINT "slot_reservation_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "slot_reservation" ADD CONSTRAINT "slot_reservation_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reference" ADD CONSTRAINT "booking_reference_booking_id_booking_id_fk" FOREIGN KEY ("organization_id","booking_id") REFERENCES "public"."booking"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reference" ADD CONSTRAINT "booking_reference_credential_id_credential_id_fk" FOREIGN KEY ("organization_id","credential_id") REFERENCES "public"."credential"("organization_id","id") ON DELETE SET NULL ("credential_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "calendar_busy_cache" ADD CONSTRAINT "calendar_busy_cache_connected_calendar_id_connected_calendar_id_fk" FOREIGN KEY ("organization_id","connected_calendar_id") REFERENCES "public"."connected_calendar"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connected_calendar" ADD CONSTRAINT "connected_calendar_credential_id_credential_id_fk" FOREIGN KEY ("organization_id","credential_id") REFERENCES "public"."credential"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connected_calendar" ADD CONSTRAINT "connected_calendar_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "credential" ADD CONSTRAINT "credential_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "credential" ADD CONSTRAINT "credential_delegation_credential_id_delegation_credential_id_fk" FOREIGN KEY ("organization_id","delegation_credential_id") REFERENCES "public"."delegation_credential"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "destination_calendar" ADD CONSTRAINT "destination_calendar_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "destination_calendar" ADD CONSTRAINT "destination_calendar_connected_calendar_id_connected_calendar_id_fk" FOREIGN KEY ("organization_id","connected_calendar_id") REFERENCES "public"."connected_calendar"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" ADD CONSTRAINT "event_type_conflict_calendar_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" ADD CONSTRAINT "event_type_conflict_calendar_connected_calendar_id_connected_calendar_id_fk" FOREIGN KEY ("organization_id","connected_calendar_id") REFERENCES "public"."connected_calendar"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_owner_user_id_user_id_fk" FOREIGN KEY ("organization_id","owner_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_webhook_id_webhook_id_fk" FOREIGN KEY ("organization_id","webhook_id") REFERENCES "public"."webhook"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_owner_user_id_user_id_fk" FOREIGN KEY ("organization_id","owner_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_event_type_id_event_type_id_fk" FOREIGN KEY ("organization_id","event_type_id") REFERENCES "public"."event_type"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow" ADD CONSTRAINT "workflow_routing_form_id_routing_form_id_fk" FOREIGN KEY ("organization_id","routing_form_id") REFERENCES "public"."routing_form"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_step" ADD CONSTRAINT "workflow_step_workflow_id_workflow_id_fk" FOREIGN KEY ("organization_id","workflow_id") REFERENCES "public"."workflow"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "instance_settings" ADD CONSTRAINT "instance_settings_updated_by_user_id_fk" FOREIGN KEY ("organization_id","updated_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("updated_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_app_id_app_id_fk" FOREIGN KEY ("organization_id","app_id") REFERENCES "public"."app"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_meeting" ADD CONSTRAINT "api_meeting_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app" ADD CONSTRAINT "app_created_by_user_id_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app_request" ADD CONSTRAINT "app_request_app_id_app_id_fk" FOREIGN KEY ("organization_id","app_id") REFERENCES "public"."app"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app_request" ADD CONSTRAINT "app_request_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app_usage" ADD CONSTRAINT "app_usage_app_id_app_id_fk" FOREIGN KEY ("organization_id","app_id") REFERENCES "public"."app"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "app_usage" ADD CONSTRAINT "app_usage_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "holiday_setting" ADD CONSTRAINT "holiday_setting_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_forward_to_user_id_user_id_fk" FOREIGN KEY ("organization_id","forward_to_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("forward_to_user_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "out_of_office" ADD CONSTRAINT "out_of_office_created_by_id_user_id_fk" FOREIGN KEY ("organization_id","created_by_id") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("created_by_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_booking_id_booking_id_fk" FOREIGN KEY ("organization_id","booking_id") REFERENCES "public"."booking"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_from_user_id_user_id_fk" FOREIGN KEY ("organization_id","from_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("from_user_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_to_user_id_user_id_fk" FOREIGN KEY ("organization_id","to_user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("to_user_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ADD CONSTRAINT "booking_reassignment_actor_id_user_id_fk" FOREIGN KEY ("organization_id","actor_id") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("actor_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "attribute" ADD CONSTRAINT "attribute_team_id_team_id_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."team"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "attribute_option" ADD CONSTRAINT "attribute_option_attribute_id_attribute_id_fk" FOREIGN KEY ("organization_id","attribute_id") REFERENCES "public"."attribute"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_attribute_id_attribute_id_fk" FOREIGN KEY ("organization_id","attribute_id") REFERENCES "public"."attribute"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_option_id_attribute_option_id_fk" FOREIGN KEY ("organization_id","option_id") REFERENCES "public"."attribute_option"("organization_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "member_attribute" ADD CONSTRAINT "member_attribute_membership_fk" FOREIGN KEY ("organization_id","team_id","user_id") REFERENCES "public"."membership"("organization_id","team_id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "blocklist_entry" ADD CONSTRAINT "blocklist_entry_created_by_user_id_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "delegation_credential" ADD CONSTRAINT "delegation_credential_created_by_user_id_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("created_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sso_provider" ADD CONSTRAINT "sso_provider_user_id_user_id_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("user_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_booking_id_booking_id_fk" FOREIGN KEY ("organization_id","booking_id") REFERENCES "public"."booking"("organization_id","id") ON DELETE SET NULL ("booking_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_updated_by_user_id_fk" FOREIGN KEY ("organization_id","updated_by") REFERENCES "public"."user"("organization_id","id") ON DELETE SET NULL ("updated_by") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "organization" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "rate_limit" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "two_factor" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "login_attempt" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "profile_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "membership" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "team" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "team_invitation" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "team_invite_link" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "instance_invitation" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "routing_form" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "routing_form_response" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "attendee" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booker_email_code" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booking" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booking_host" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "date_override" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type_duration_option" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type_host" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type_host_group" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type_location" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type_question" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "private_link" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "schedule" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "schedule_rule" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "slot_reservation" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booking_reference" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "calendar_busy_cache" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "connected_calendar" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "credential" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "destination_calendar" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "event_type_conflict_calendar" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "webhook" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "webhook_delivery" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "workflow" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "workflow_step" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "instance_asset" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "instance_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "api_idempotency" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "api_meeting" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "app" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "app_request" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "app_usage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "holiday_setting" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "out_of_office" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booking_reassignment" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "attribute" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "attribute_option" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "member_attribute" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_event" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "blocklist_entry" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delegation_credential" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sso_provider" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payment" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payment_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "account" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "rate_limit" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "session" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "two_factor" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "user" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "verification" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "login_attempt" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "profile_settings" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "membership" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "team" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "team_invitation" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "team_invite_link" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "instance_invitation" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "routing_form" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "routing_form_response" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "attendee" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booker_email_code" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booking" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booking_host" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "date_override" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type_duration_option" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type_host" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type_host_group" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type_location" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type_question" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "private_link" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "schedule" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "schedule_rule" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "slot_reservation" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booking_reference" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "calendar_busy_cache" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "connected_calendar" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "credential" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "destination_calendar" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "event_type_conflict_calendar" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "webhook" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "webhook_delivery" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "workflow" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "workflow_step" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "instance_asset" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "instance_settings" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "api_idempotency" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "api_meeting" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app_request" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "app_usage" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "holiday_setting" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "out_of_office" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booking_reassignment" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "attribute" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "attribute_option" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "member_attribute" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "audit_event" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "blocklist_entry" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "delegation_credential" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "sso_provider" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "payment" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "payment_settings" AS PERMISSIVE FOR ALL TO public USING ("organization_id" = current_setting('app.organization_id', true)) WITH CHECK ("organization_id" = current_setting('app.organization_id', true));
--> statement-breakpoint
CREATE POLICY "organization_isolation" ON "organization" AS PERMISSIVE FOR ALL TO public USING ("id" = current_setting('app.organization_id', true)) WITH CHECK ("id" = current_setting('app.organization_id', true));
