import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { apiIdempotency, user } from "@/db/schema";
import type { ApiCaller } from "@/lib/api/auth";
import { IDEMPOTENCY_LEASE_MS, IDEMPOTENCY_TTL_MS, pruneIdempotency, requestHash, withIdempotency } from "@/lib/api/idempotency";
import { ok } from "@/lib/api/respond";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const NOW = Date.parse("2026-10-01T10:00:00Z");
const caller = { user: { id: "u1" } } as unknown as ApiCaller;
const other = { user: { id: "u2" } } as unknown as ApiCaller;

const req = (path: string, key: string | null, body: unknown = { a: 1 }) =>
  new Request(`https://cal.test${path}`, { method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body) });

/** A handler that counts its calls and answers the count. */
function counter(status = 201) {
  const state = { calls: 0 };
  const run = async () => {
    state.calls += 1;
    return ok(undefined, { n: state.calls }, { status });
  };
  return { state, run };
}

describe("withIdempotency (API-011)", () => {
  beforeEach(async () => {
    await resetDatabase(db);
    await db.insert(user).values([
      { id: "u1", name: "Ada", email: "ada@example.com", username: "ada", emailVerified: true, timeZone: "UTC" },
      { id: "u2", name: "Bo", email: "bo@example.com", username: "bo", emailVerified: true, timeZone: "UTC" },
    ]);
  });

  it("replays the stored answer for the same key and body, running once", async () => {
    const { state, run } = counter();
    const first = await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    const again = await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW + 1000 });
    expect(state.calls).toBe(1);
    expect(first.status).toBe(201);
    expect(first.headers.get("Idempotent-Replayed")).toBeNull();
    expect(again.status).toBe(201);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect((await again.json()).data).toEqual({ n: 1 });
  });

  it("refuses the same key with another body", async () => {
    const { run } = counter();
    await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    const res = await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 2 }, run, { required: true, now: NOW });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("idempotency_conflict");
  });

  it("answers 400 without a key when one is required and runs without when optional", async () => {
    const { state, run } = counter();
    const missing = await withIdempotency(db, req("/api/v1/bookings", null), caller, {}, run, { required: true, now: NOW });
    expect(missing.status).toBe(400);
    expect(state.calls).toBe(0);
    const optional = await withIdempotency(db, req("/api/v1/bookings", null), caller, {}, run, { required: false, now: NOW });
    expect(optional.status).toBe(201);
    expect(state.calls).toBe(1);
    expect(await db.$count(apiIdempotency)).toBe(0);
    const long = await withIdempotency(db, req("/api/v1/bookings", "k".repeat(256)), caller, {}, run, { required: false, now: NOW });
    expect(long.status).toBe(400);
  });

  it("treats the same key and body on two concrete paths, or for two people, as separate requests", async () => {
    const { state, run } = counter();
    await withIdempotency(db, req("/api/v1/bookings/aaa/reschedule", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    await withIdempotency(db, req("/api/v1/bookings/bbb/reschedule", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    await withIdempotency(db, req("/api/v1/bookings/aaa/reschedule", "k1"), other, { a: 1 }, run, { required: true, now: NOW });
    expect(state.calls).toBe(3);
  });

  it("reclaims an abandoned in-flight claim and refuses one within its lease", async () => {
    const route = "POST /api/v1/bookings";
    const base = { userId: "u1", key: "k1", route, requestHash: "x" };
    await db.insert(apiIdempotency).values({ id: "dead", ...base, status: null, expiresAt: new Date(NOW - 1) });
    const { state, run } = counter();
    const reclaimed = await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    expect(reclaimed.status).toBe(201);
    expect(state.calls).toBe(1);

    await db.delete(apiIdempotency);
    await db.insert(apiIdempotency).values({ id: "live", ...base, requestHash: requestHash({ a: 1 }), status: null, expiresAt: new Date(NOW + IDEMPOTENCY_LEASE_MS) });
    const busy = await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    expect(busy.status).toBe(409);
    expect((await busy.json()).error.message).toContain("still being processed");
    expect(state.calls).toBe(1);
  });

  it("deletes the claim after a 500 and after a thrown error, so a retry runs", async () => {
    let calls = 0;
    const run = async () => {
      calls += 1;
      if (calls === 1) return ok(undefined, null, { status: 500 });
      if (calls === 2) throw new Error("boom");
      return ok(undefined, { done: true }, { status: 200 });
    };
    const call = () => withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    expect((await call()).status).toBe(500);
    expect(await db.$count(apiIdempotency)).toBe(0);
    await expect(call()).rejects.toThrow("boom");
    expect(await db.$count(apiIdempotency)).toBe(0);
    expect((await call()).status).toBe(200);
    expect(calls).toBe(3);
  });

  it("stores a 4xx answer for 24 hours and replays its error", async () => {
    const run = async () => Response.json({ data: null, error: { code: "validation_failed", message: "no" }, meta: { requestId: "r" } }, { status: 400 });
    await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    const [stored] = await db.select().from(apiIdempotency);
    expect(stored.expiresAt.getTime()).toBe(NOW + IDEMPOTENCY_TTL_MS);
    const again = await withIdempotency(db, req("/api/v1/bookings", "k1"), caller, { a: 1 }, run, { required: true, now: NOW });
    expect(again.status).toBe(400);
    expect((await again.json()).error.code).toBe("validation_failed");
  });

  it("prunes only expired rows", async () => {
    const base = { userId: "u1", route: "POST /x", requestHash: "h" };
    await db.insert(apiIdempotency).values([
      { id: "old", ...base, key: "a", expiresAt: new Date(NOW - 1) },
      { id: "new", ...base, key: "b", expiresAt: new Date(NOW + 1000) },
    ]);
    expect(await pruneIdempotency(db, NOW)).toBe(1);
    expect((await db.select().from(apiIdempotency).where(eq(apiIdempotency.id, "new"))).length).toBe(1);
    expect(await db.$count(apiIdempotency)).toBe(1);
  });
});
