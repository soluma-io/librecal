import { sql } from "drizzle-orm";
import type { Database } from "@/db/client";

/**
 * Helpers for the tests of many organizations in one database (ADR-0023).
 *
 * Row-level security does not apply to superusers or to the role that owns the tables, which is
 * what `testDatabase()` connects as. The tests therefore read and write through an app role that is
 * neither, like the role a shared server serves requests with.
 */

export const APP_ROLE = "meetpad_app_test";
const APP_PASSWORD = "meetpad_app_test";

/** Creates the app role (once) with the rights the documented app role has. */
export async function createAppRole(db: Database): Promise<void> {
  await db.execute(
    sql.raw(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
      CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${APP_PASSWORD}' NOSUPERUSER NOBYPASSRLS;
    END IF;
  END $$`),
  );
  await db.execute(sql.raw(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`));
  await db.execute(sql.raw(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}`));
  await db.execute(sql.raw(`GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`));
  // Deleting an organization cascades into every tenant table past row-level security.
  await db.execute(sql.raw(`REVOKE INSERT, UPDATE, DELETE ON "organization" FROM ${APP_ROLE}`));
}

/** The owner's connection string with the app role's credentials. */
export function appRoleUrl(ownerUrl: string): string {
  const url = new URL(ownerUrl);
  url.username = APP_ROLE;
  url.password = APP_PASSWORD;
  return url.toString();
}

/** The PostgreSQL error behind a refused query, so a test fails if the refusal has another cause. */
export async function pgError(query: PromiseLike<unknown>): Promise<{ code?: string; constraint?: string }> {
  try {
    await query;
  } catch (err) {
    const cause =
      (err as { cause?: { code?: string; constraint?: string } }).cause ??
      (err as { code?: string; constraint?: string });
    return { code: cause.code, constraint: cause.constraint };
  }
  throw new Error("the query was not refused");
}

export const RLS_REFUSED = "42501";
export const FK_REFUSED = "23503";

/**
 * Removes every organization but `default`, with all their rows. The audit log is append-only by
 * trigger, and the cascade would delete its rows, so the guard is off for this transaction (the
 * test role owns the table; production code never does this).
 */
export async function removeOtherOrganizations(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE "audit_event" DISABLE TRIGGER USER`);
    await tx.execute(sql`DELETE FROM "organization" WHERE "id" <> 'default'`);
    await tx.execute(sql`ALTER TABLE "audit_event" ENABLE TRIGGER USER`);
  });
}
