import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { apiIdempotency, user } from "@/db/schema";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const row = (id: string, over: Partial<typeof apiIdempotency.$inferInsert> = {}) => ({
  id,
  userId: "u1",
  key: "k1",
  route: "POST /api/v1/bookings",
  requestHash: "h",
  expiresAt: new Date("2026-10-02T00:00:00Z"),
  ...over,
});

describe("v0.9.0 schema", () => {
  beforeEach(async () => {
    await resetDatabase(db);
    await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com", username: "ada", emailVerified: true, timeZone: "UTC" });
  });

  it("refuses a second row for the same user, route and key", async () => {
    await db.insert(apiIdempotency).values(row("a1"));
    await expect(db.insert(apiIdempotency).values(row("a2"))).rejects.toMatchObject({ cause: { code: "23505", constraint: "api_idempotency_key_idx" } });
    await db.insert(apiIdempotency).values(row("a3", { route: "POST /api/v1/bookings/x/reschedule" }));
  });

  it("refuses a key over 255 characters and an empty key", async () => {
    await expect(db.insert(apiIdempotency).values(row("a1", { key: "k".repeat(256) }))).rejects.toMatchObject({
      cause: { code: "23514", constraint: "api_idempotency_key_length" },
    });
    await expect(db.insert(apiIdempotency).values(row("a2", { key: "" }))).rejects.toMatchObject({ cause: { code: "23514", constraint: "api_idempotency_key_length" } });
    await db.insert(apiIdempotency).values(row("a3", { key: "k".repeat(255) }));
  });

  it("deletes a person's rows with the person", async () => {
    await db.insert(apiIdempotency).values(row("a1"));
    await db.delete(user).where(eq(user.id, "u1"));
    expect(await db.$count(apiIdempotency)).toBe(0);
  });
});
