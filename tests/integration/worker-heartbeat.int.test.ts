import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { workerHeartbeat } from "@/db/schema";
import { checkReadiness } from "@/lib/health";
import { beat, HEARTBEAT_INTERVAL_MS, readWorkerHealth, startHeartbeat, WORKER_STALE_AFTER_MS } from "@/lib/worker-heartbeat";
import { testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const t0 = new Date("2026-12-06T10:00:00Z");
const later = (ms: number) => new Date(t0.getTime() + ms);

describe("worker heartbeat (NFR-010)", () => {
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE "worker_heartbeat"`);
  });

  it("reports missing before any worker has beaten", async () => {
    expect(await readWorkerHealth(db, t0)).toEqual({ ok: false, state: "missing" });
  });

  it("is ok while the newest beat is fresh, stale once it is older than two minutes", async () => {
    await beat(db, { workerId: "w1", version: "0.9.2", startedAt: t0 }, t0);
    expect(await readWorkerHealth(db, later(WORKER_STALE_AFTER_MS))).toEqual({ ok: true, state: "ok", lastBeatAt: t0.toISOString(), workers: 1 });
    expect(await readWorkerHealth(db, later(WORKER_STALE_AFTER_MS + 1))).toMatchObject({ ok: false, state: "stale", lastBeatAt: t0.toISOString() });
  });

  it("updates one row per worker and judges a single worker on its own row", async () => {
    await beat(db, { workerId: "w1", version: "0.9.2", startedAt: t0 }, t0);
    await beat(db, { workerId: "w2", version: "0.9.2", startedAt: t0 }, t0);
    await beat(db, { workerId: "w2", version: "0.9.2", startedAt: t0 }, later(3 * 60_000));
    expect(await db.select().from(workerHeartbeat)).toHaveLength(2);
    const now = later(4 * 60_000);
    // Any worker alive: jobs are processed.
    expect(await readWorkerHealth(db, now)).toMatchObject({ ok: true, workers: 1 });
    // But w1 itself is stale, which is what its container healthcheck asks.
    expect(await readWorkerHealth(db, now, "w1")).toMatchObject({ ok: false, state: "stale" });
    expect(await readWorkerHealth(db, now, "w2")).toMatchObject({ ok: true, state: "ok" });
    expect(await readWorkerHealth(db, now, "w3")).toEqual({ ok: false, state: "missing" });
  });

  it("drops rows of workers gone for a day", async () => {
    await beat(db, { workerId: "old", version: "0.9.1", startedAt: t0 }, t0);
    await beat(db, { workerId: "new", version: "0.9.2", startedAt: t0 }, later(25 * 60 * 60_000));
    expect((await db.select().from(workerHeartbeat)).map((r) => r.workerId)).toEqual(["new"]);
  });

  it("beats at once on start and again every interval, and stops", async () => {
    let now = t0;
    const timers: Array<() => void> = [];
    const heartbeat = startHeartbeat(db, { workerId: "w1", version: "0.9.2" }, {
      now: () => now,
      setInterval: (fn) => {
        timers.push(fn);
        return 1 as unknown as ReturnType<typeof setInterval>;
      },
      clearInterval: () => timers.splice(0),
    });
    await heartbeat.ready;
    expect(await readWorkerHealth(db, t0, "w1")).toMatchObject({ lastBeatAt: t0.toISOString() });
    now = later(HEARTBEAT_INTERVAL_MS);
    timers[0]!();
    await heartbeat.idle();
    expect(await readWorkerHealth(db, now, "w1")).toMatchObject({ lastBeatAt: now.toISOString() });
    await heartbeat.stop();
    expect(timers).toHaveLength(0);
  });

  it("readiness reports the worker but does not fail on it", async () => {
    const missing = await checkReadiness(db, async () => true);
    expect(missing.ok).toBe(true);
    expect(missing.checks.worker).toEqual({ ok: false, state: "missing" });
    await beat(db, { workerId: "w1", version: "0.9.2", startedAt: new Date() }, new Date());
    const fresh = await checkReadiness(db, async () => true);
    expect(fresh.checks.worker).toMatchObject({ ok: true, state: "ok", workers: 1 });
  });
});
