import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Worker heartbeats (NFR-010): every worker process writes its row every 30 seconds, keyed by
 * its host name (the container id under Docker), so readiness can tell whether jobs are being
 * processed and `node worker.js --health` can check its own process.
 */
export const workerHeartbeat = pgTable("worker_heartbeat", {
  workerId: text("worker_id").primaryKey(),
  version: text("version").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  beatAt: timestamp("beat_at", { withTimezone: true }).notNull(),
});
