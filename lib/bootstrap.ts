import { Pool } from "pg";
import { getPool, ownerDatabaseUrl } from "@/db/client";
import { runMigrations } from "@/db/migrate";
import { EnvValidationError, getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { appRoleProblem } from "@/lib/tenant/role-check";

/**
 * Web process startup, called once from instrumentation.ts `register()` before requests are
 * served: validate config (ADM-002), migrate (ADM-001), optionally start inline workers.
 */
export async function bootstrap(): Promise<void> {
  let env;
  try {
    env = getEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  if (env.MIGRATE_ON_START) {
    // Migrations run as the owner of the tables (DATABASE_OWNER_URL, else DATABASE_URL).
    const owner = env.DATABASE_OWNER_URL ? new Pool({ connectionString: ownerDatabaseUrl(env), max: 1 }) : getPool();
    try {
      await runMigrations(owner);
    } finally {
      if (owner !== getPool()) await owner.end();
    }
    logger.info("db.migrated");
  }

  // ADR-0023: several organizations are kept apart by row-level security, which a superuser, a
  // BYPASSRLS role or the tables' owner skips. Such an app role would serve every organization's
  // rows to every host, so the server refuses to start instead.
  if (env.MULTI_TENANT) {
    const problem = await appRoleProblem(getPool());
    if (problem) {
      process.stderr.write(`MULTI_TENANT=true needs DATABASE_URL to be an app role under row-level security, but ${problem}. See docs/03-architecture/self-hosting.md.\n`);
      process.exit(1);
    }
  }

  if (env.WORKER_MODE === "inline") {
    const { startWorker } = await import("@/jobs/start");
    const worker = await startWorker(env);
    // Let in-flight jobs finish when the web process is stopped (e.g. docker stop).
    process.once("SIGTERM", () => void worker.stop());
  }
}
