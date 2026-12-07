-- LibreCal is now Meetpad. The Identity tab saved the app name even when it was the default, so
-- clear LibreCal's old defaults (null means "the built-in default"); names an admin chose stay.
UPDATE "instance_settings" SET "app_name" = NULL WHERE "app_name" = 'LibreCal';--> statement-breakpoint
UPDATE "instance_settings" SET "landing_body" = NULL
WHERE "landing_body" = 'LibreCal is open-source scheduling with everything Cal.com does for scheduling, with no team or paid restrictions. Share a link, let people book time with you, and keep your data on your own server.';
