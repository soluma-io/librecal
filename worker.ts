/**
 * Background worker entry point (`node worker.js` in the image, `npm run worker:dev` locally).
 * Runs the pg-boss consumers: email, booking effects, webhooks, workflows, SMS, calendar sync and
 * maintenance. `node worker.js --health` is the worker container's healthcheck: it exits 0 when
 * this host's worker wrote its heartbeat in the last two minutes, 1 otherwise.
 */
import { createDatabase } from "@/db/client";
import { startWorker } from "@/jobs/start";
import { EnvValidationError, getEnv } from "@/lib/env";
import { errorSummary, logger } from "@/lib/logger";
import { readWorkerHealth, workerId } from "@/lib/worker-heartbeat";

async function health(): Promise<number> {
  const { db, pool } = createDatabase(getEnv().DATABASE_URL, 1);
  try {
    const result = await readWorkerHealth(db, new Date(), workerId());
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return result.ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

async function main() {
  if (process.argv.includes("--health")) process.exit(await health());
  const worker = await startWorker(getEnv());

  const shutdown = async (signal: string) => {
    logger.info("worker.stopping", { signal });
    await worker.stop();
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error) => {
  if (error instanceof EnvValidationError) process.stderr.write(`${error.message}\n`);
  else logger.error("worker.crashed", errorSummary(error));
  process.exit(1);
});
