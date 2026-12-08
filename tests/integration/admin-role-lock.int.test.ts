import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { ADMIN_ROLE_LOCK } from "@/lib/auth/admin";
import { testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

/** True when another session can take the advisory lock named `key` right now. */
async function free(key: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const result = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(hashtext(${key})) AS got`);
    return (result.rows[0] as { got: boolean }).got;
  });
}

describe("the admin role lock", () => {
  it("takes the Meetpad key and the key processes before 0.21 take, so a rolling upgrade stays serialized", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => (taken = resolve));
    const holder = db.transaction(async (tx) => {
      await tx.execute(ADMIN_ROLE_LOCK);
      taken();
      await held;
    });
    await lockTaken;
    expect(await free("meetpad:first-admin")).toBe(false);
    expect(await free("opencalendar:first-admin")).toBe(false);
    release();
    await holder;
    expect(await free("meetpad:first-admin")).toBe(true);
    expect(await free("opencalendar:first-admin")).toBe(true);
  });
});
