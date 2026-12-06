import { hostname } from "node:os";
import { eq, lt, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { workerHeartbeat } from "@/db/schema";
import { errorSummary, logger } from "@/lib/logger";

/** How often a running worker writes its heartbeat. */
export const HEARTBEAT_INTERVAL_MS = 30_000;
/** A heartbeat older than this means the worker is gone or stuck (four missed beats). */
export const WORKER_STALE_AFTER_MS = 2 * 60_000;
/** Rows of workers that stopped beating this long ago are removed (old containers). */
const FORGET_AFTER_MS = 24 * 60 * 60_000;

/** One row per worker process: the host name is the container id under Docker. */
export const workerId = (): string => hostname();

export type WorkerIdentity = { workerId: string; version: string; startedAt: Date };

export type WorkerHealth =
  | { ok: false; state: "missing" }
  | { ok: boolean; state: "ok" | "stale"; lastBeatAt: string; workers: number };

/** Writes (or refreshes) this worker's row and forgets workers silent for a day. */
export async function beat(db: Database, worker: WorkerIdentity, now: Date): Promise<void> {
  await db
    .insert(workerHeartbeat)
    .values({ ...worker, beatAt: now })
    .onConflictDoUpdate({
      target: workerHeartbeat.workerId,
      set: { version: worker.version, startedAt: worker.startedAt, beatAt: now },
    });
  await db.delete(workerHeartbeat).where(lt(workerHeartbeat.beatAt, new Date(now.getTime() - FORGET_AFTER_MS)));
}

/**
 * Whether jobs are being processed: the newest heartbeat (of `workerId`, else of any worker) is
 * at most two minutes old. `workers` counts the workers with a fresh beat.
 */
export async function readWorkerHealth(db: Database, now: Date, workerId?: string): Promise<WorkerHealth> {
  const freshSince = new Date(now.getTime() - WORKER_STALE_AFTER_MS);
  const [row] = await db
    .select({
      lastBeatAt: sql<Date>`max(${workerHeartbeat.beatAt})`.mapWith(workerHeartbeat.beatAt),
      fresh: sql<number>`count(*) filter (where ${workerHeartbeat.beatAt} >= ${freshSince})`.mapWith(Number),
    })
    .from(workerHeartbeat)
    .where(workerId === undefined ? undefined : eq(workerHeartbeat.workerId, workerId));
  if (!row?.lastBeatAt) return { ok: false, state: "missing" };
  const ok = row.fresh > 0;
  return { ok, state: ok ? "ok" : "stale", lastBeatAt: row.lastBeatAt.toISOString(), workers: row.fresh };
}

type Timers = {
  now?: () => Date;
  setInterval?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearInterval?: (handle: ReturnType<typeof setInterval>) => void;
};

/**
 * Beats once now and then every 30 seconds until stopped. A failed beat is logged and the next
 * one tries again; the worker keeps running (readiness shows it as stale if it lasts).
 */
export function startHeartbeat(db: Database, worker: Omit<WorkerIdentity, "startedAt">, timers: Timers = {}) {
  const now = timers.now ?? (() => new Date());
  const identity: WorkerIdentity = { ...worker, startedAt: now() };
  let pending: Promise<void> = Promise.resolve();
  const tick = () => {
    pending = pending.then(() =>
      beat(db, identity, now()).catch((error) => logger.warn("worker.heartbeat_failed", errorSummary(error))),
    );
    return pending;
  };
  const ready = tick();
  const handle = (timers.setInterval ?? setInterval)(() => void tick(), HEARTBEAT_INTERVAL_MS);
  if (typeof handle === "object" && "unref" in handle) handle.unref();
  return {
    ready,
    /** Resolves when no beat is in flight (tests). */
    idle: () => pending,
    stop: async () => {
      (timers.clearInterval ?? clearInterval)(handle);
      await pending;
    },
  };
}
