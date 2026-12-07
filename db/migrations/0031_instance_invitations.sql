CREATE TABLE "instance_invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"invited_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "instance_invitation" ADD CONSTRAINT "instance_invitation_invited_by_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "instance_invitation_email_idx" ON "instance_invitation" USING btree ("email");--> statement-breakpoint
CREATE INDEX "instance_invitation_expires_idx" ON "instance_invitation" USING btree ("expires_at");