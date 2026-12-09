import type { PgBoss } from "pg-boss";
import { createDatabase, ownerDatabaseUrl } from "@/db/client";
import { createTenantDatabase, currentOrganization } from "@/db/tenant";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { createSmtpMailer } from "@/lib/email/transport";
import type { Env } from "@/lib/env";
import { startBoss } from "@/lib/jobs/boss";
import { logger } from "@/lib/logger";
import { appRoleProblem } from "@/lib/tenant/role-check";
import { startHeartbeat, workerId } from "@/lib/worker-heartbeat";
import pkg from "@/package.json";
import { registerWorkers } from "./register";

export type RunningWorker = { boss: PgBoss; stop: () => Promise<void> };

/** Starts the pg-boss worker role with all consumers. Used by worker.ts and WORKER_MODE=inline. */
export async function startWorker(env: Env): Promise<RunningWorker> {
  // Jobs run on the app's connection as their own organization (runAsTenant in each consumer);
  // pg-boss's own tables, the heartbeat and the maintenance cron use the owner's.
  const { db, pool } = createTenantDatabase(env.DATABASE_URL, 3, { resolveOrganization: currentOrganization });
  // As at the web's startup: on a server with several organizations, jobs must run under row-level security.
  if (env.MULTI_TENANT) {
    const problem = await appRoleProblem(pool);
    if (problem) {
      await pool.end();
      throw new Error(`MULTI_TENANT=true needs DATABASE_URL to be an app role under row-level security, but ${problem}.`);
    }
  }
  const owner = env.DATABASE_OWNER_URL ? createDatabase(env.DATABASE_OWNER_URL, 2) : { db, pool };
  const boss = await startBoss(ownerDatabaseUrl(env), "worker");
  await registerWorkers(boss, {
    db,
    ownerDb: owner.db,
    mailer: createSmtpMailer(env),
    from: env.SMTP_FROM,
    cipher: cipherFromEnv(env),
    env,
  });
  const heartbeat = startHeartbeat(owner.db, { workerId: workerId(), version: pkg.version });
  logger.info("worker.started");
  return {
    boss,
    stop: async () => {
      await heartbeat.stop();
      await boss.stop({ graceful: true, timeout: 20_000 });
      await pool.end();
      if (owner.pool !== pool) await owner.pool.end();
    },
  };
}
