-- Webhook steps are for admins only: delete them on workflows owned by anyone else. The workflows keep their other steps.
DELETE FROM "workflow_step" USING "workflow", "user"
WHERE "workflow_step"."workflow_id" = "workflow"."id"
  AND "workflow"."owner_user_id" = "user"."id"
  AND "workflow_step"."kind" = 'webhook'
  AND "user"."role" <> 'admin';--> statement-breakpoint
-- A chain runs position 0, 1, 2 and so on: close the gaps the deleted steps left, keeping each step's id.
CREATE TEMP TABLE "workflow_step_renumbered" ON COMMIT DROP AS
SELECT "id", "workflow_id", "kind", "config", "new_position" FROM (
  SELECT "id", "workflow_id", "kind", "config", "position",
    (row_number() OVER (PARTITION BY "workflow_id" ORDER BY "position") - 1)::integer AS "new_position"
  FROM "workflow_step"
) AS "ranked"
WHERE "position" <> "new_position";--> statement-breakpoint
DELETE FROM "workflow_step" WHERE "id" IN (SELECT "id" FROM "workflow_step_renumbered");--> statement-breakpoint
INSERT INTO "workflow_step" ("id", "workflow_id", "position", "kind", "config")
SELECT "id", "workflow_id", "new_position", "kind", "config" FROM "workflow_step_renumbered";--> statement-breakpoint
DROP TABLE "workflow_step_renumbered";--> statement-breakpoint
DROP TABLE "api_connect" CASCADE;--> statement-breakpoint
DROP TABLE "api_key" CASCADE;--> statement-breakpoint
ALTER TABLE "team_invite_link" DROP CONSTRAINT "team_invite_link_role";--> statement-breakpoint
ALTER TABLE "membership" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "team_invitation" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "team_invite_link" DROP COLUMN "role";--> statement-breakpoint
DROP TYPE "public"."team_role";--> statement-breakpoint
DROP TYPE "public"."api_connect_status";
