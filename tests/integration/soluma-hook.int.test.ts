import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { account, session, user } from "@/db/schema";
import { setDisabledBySubject } from "@/features/admin-users/server/by-subject";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const day = (n: number) => new Date(Date.UTC(2030, 0, n));

beforeEach(async () => {
  await resetDatabase(db);
  await db.insert(user).values([
    { id: "a1", name: "Ada Admin", email: "ada@example.com", role: "admin" },
    { id: "u1", name: "Grace", email: "grace@example.com" },
  ]);
  await db.insert(account).values([
    { id: "ac1", userId: "a1", providerId: OIDC_PROVIDER_ID, accountId: "sub-ada" },
    { id: "ac2", userId: "u1", providerId: OIDC_PROVIDER_ID, accountId: "sub-grace" },
    { id: "ac3", userId: "u1", providerId: OIDC_PROVIDER_ID, accountId: "old-grace" },
  ]);
  await db.insert(session).values([
    { id: "s1", userId: "u1", token: "t1", expiresAt: day(30) },
    { id: "s2", userId: "u1", token: "t2", expiresAt: day(30) },
    { id: "s3", userId: "a1", token: "t3", expiresAt: day(30) },
  ]);
});

const disabledAt = async (id: string) => (await db.select({ d: user.disabledAt }).from(user).where(eq(user.id, id)))[0]?.d;
const sessionsOf = async (id: string) => (await db.select().from(session).where(eq(session.userId, id))).length;

describe("setDisabledBySubject (Soluma accounts hook, AUTH-007)", () => {
  it("turns the account off by its provider subject and ends its sessions at once", async () => {
    expect(await setDisabledBySubject(db, "sub-grace", true, day(2))).toEqual({ ok: true, found: 1, changed: 1, sessionsEnded: 2 });
    expect(await disabledAt("u1")).toEqual(day(2));
    expect(await sessionsOf("u1")).toBe(0);
    expect(await sessionsOf("a1")).toBe(1);
    expect(await setDisabledBySubject(db, "sub-grace", true, day(3))).toEqual({ ok: true, found: 1, changed: 0, sessionsEnded: 0 });
    expect(await disabledAt("u1")).toEqual(day(2));
  });

  it("turns it on again", async () => {
    await setDisabledBySubject(db, "sub-grace", true);
    expect(await setDisabledBySubject(db, "sub-grace", false)).toEqual({ ok: true, found: 1, changed: 1, sessionsEnded: 0 });
    expect(await disabledAt("u1")).toBeNull();
  });

  it("does nothing for an unknown subject, or another provider's", async () => {
    await db.insert(account).values({ id: "ac4", userId: "u1", providerId: "google", accountId: "g-1" });
    expect(await setDisabledBySubject(db, "nobody", true)).toEqual({ ok: true, found: 0, changed: 0, sessionsEnded: 0 });
    expect(await setDisabledBySubject(db, "g-1", true)).toEqual({ ok: true, found: 0, changed: 0, sessionsEnded: 0 });
    expect(await disabledAt("u1")).toBeNull();
  });

  it("never turns off the last active admin", async () => {
    expect(await setDisabledBySubject(db, "sub-ada", true)).toEqual({ ok: false, reason: "LAST_ADMIN" });
    expect(await disabledAt("a1")).toBeNull();
    expect(await sessionsOf("a1")).toBe(1);
  });
});
