import { sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { readWorkerHealth, type WorkerHealth } from "@/lib/worker-heartbeat";

export type CheckResult = { ok: boolean; error?: string };
export type Readiness = {
  ok: boolean;
  checks: { database: CheckResult; jobQueue: CheckResult; worker: WorkerHealth | CheckResult };
};

async function check(fn: () => Promise<boolean>): Promise<CheckResult> {
  try {
    return (await fn()) ? { ok: true } : { ok: false, error: "not ready" };
  } catch (error) {
    // Only the error class name: messages can contain connection strings.
    return { ok: false, error: error instanceof Error ? error.name : "error" };
  }
}

/**
 * Readiness (ADM-004): the database answers and the pg-boss schema is installed. It also reports
 * the worker's heartbeat (NFR-010) without failing on it: the compose file starts the worker only
 * once the app is ready, so a missing worker must not hold the app back. Monitors that should
 * alert on a dead worker use `/api/health/worker`.
 */
export async function checkReadiness(db: Database, jobQueueInstalled: () => Promise<boolean>, now = new Date()): Promise<Readiness> {
  const database = await check(async () => {
    await db.execute(sql`SELECT 1`);
    return true;
  });
  const jobQueue = database.ok ? await check(jobQueueInstalled) : { ok: false, error: "database unavailable" };
  const worker = database.ok ? await workerCheck(db, now) : { ok: false, error: "database unavailable" };
  return { ok: database.ok && jobQueue.ok, checks: { database, jobQueue, worker } };
}

/** The worker's heartbeat, or the error class name if it can't be read. */
export async function workerCheck(db: Database, now = new Date()): Promise<WorkerHealth | CheckResult> {
  try {
    return await readWorkerHealth(db, now);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.name : "error" };
  }
}
