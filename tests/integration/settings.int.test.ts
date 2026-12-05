import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { user } from "@/db/schema";
import { userLimitsSchema } from "@/features/settings/schemas";
import { getProfile, getUserLimits, saveUserLimits, setTimeZone, updateProfile } from "@/features/settings/server/service";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);
beforeEach(async () => {
  await resetDatabase(db);
  await db.insert(user).values([
    { id: "u1", name: "Ada", email: "ada@example.com", username: "ada" },
    { id: "u2", name: "Grace", email: "grace@example.com" },
  ]);
});

const input = {
  name: "Grace Hopper",
  username: "grace",
  timeZone: "America/New_York",
  locale: "en" as const,
  weekStart: 0 as const,
  timeFormat: 12 as const,
  theme: "light" as const,
  allowDynamicGroup: false,
};

describe("profile settings service (ADM-005)", () => {
  it("returns defaults for a user without saved profile settings", async () => {
    const profile = await getProfile(db, "u2");
    expect(profile).toMatchObject({ name: "Grace", username: null, timeZone: "UTC", theme: "system" });
  });

  it("updates only the given user's row", async () => {
    expect(await updateProfile(db, "u2", input)).toEqual({ ok: true });
    expect(await getProfile(db, "u2")).toMatchObject(input);
    expect(await getProfile(db, "u1")).toMatchObject({ name: "Ada", username: "ada", timeZone: "UTC" });
  });

  it("sets only the time zone, only for that user", async () => {
    await setTimeZone(db, "u2", "Europe/Istanbul");
    expect(await getProfile(db, "u2")).toMatchObject({ name: "Grace", username: null, timeZone: "Europe/Istanbul" });
    expect((await getProfile(db, "u1"))?.timeZone).toBe("UTC");
  });

  it("is idempotent for repeated saves", async () => {
    await updateProfile(db, "u2", input);
    expect(await updateProfile(db, "u2", { ...input, theme: "dark" })).toEqual({ ok: true });
    expect((await getProfile(db, "u2"))?.theme).toBe("dark");
  });

  it("reports a taken username without changing anything", async () => {
    const result = await updateProfile(db, "u2", { ...input, username: "ada" });
    expect(result).toEqual({ ok: false, error: "USERNAME_TAKEN" });
    expect((await getProfile(db, "u2"))?.name).toBe("Grace");
  });

  it("treats usernames case-insensitively", async () => {
    await db.update(user).set({ username: "Ada" }).where(eq(user.id, "u1"));
    expect(await updateProfile(db, "u2", { ...input, username: "ada" })).toEqual({ ok: false, error: "USERNAME_TAKEN" });
  });

  it("saves one setting and leaves the others as they were", async () => {
    await updateProfile(db, "u2", input);
    expect(await updateProfile(db, "u2", { theme: "dark" })).toEqual({ ok: true });
    expect(await updateProfile(db, "u2", { weekStart: 1 })).toEqual({ ok: true });
    expect(await getProfile(db, "u2")).toMatchObject({ ...input, theme: "dark", weekStart: 1 });
    // A first save of a switch, before any other setting was saved.
    expect(await updateProfile(db, "u1", { allowDynamicGroup: true })).toEqual({ ok: true });
    expect(await getProfile(db, "u1")).toMatchObject({ name: "Ada", username: "ada", theme: "system", allowDynamicGroup: true });
    expect(await updateProfile(db, "u2", { username: "ada" })).toEqual({ ok: false, error: "USERNAME_TAKEN" });
  });

  it("returns null for an unknown user", async () => {
    expect(await getProfile(db, "missing")).toBeNull();
  });
});

describe("user booking limits (TEAM-017)", () => {
  it("defaults to no limits and saves only the given user's row", async () => {
    expect(await getUserLimits(db, "u1")).toEqual({ bookingLimits: {}, durationLimits: {} });
    await saveUserLimits(db, "u1", { bookingLimits: { day: 2, week: 8 }, durationLimits: { day: 240 } });
    expect(await getUserLimits(db, "u1")).toEqual({ bookingLimits: { day: 2, week: 8 }, durationLimits: { day: 240 } });
    expect(await getUserLimits(db, "u2")).toEqual({ bookingLimits: {}, durationLimits: {} });
    await saveUserLimits(db, "u1", { bookingLimits: {}, durationLimits: {} });
    expect(await getUserLimits(db, "u1")).toEqual({ bookingLimits: {}, durationLimits: {} });
  });

  it("keeps the other profile settings when limits are saved", async () => {
    await updateProfile(db, "u1", { ...input, username: "ada", theme: "dark" });
    await saveUserLimits(db, "u1", { bookingLimits: { day: 1 }, durationLimits: {} });
    expect(await getProfile(db, "u1")).toMatchObject({ theme: "dark" });
    await updateProfile(db, "u1", { ...input, username: "ada", theme: "light" });
    expect((await getUserLimits(db, "u1")).bookingLimits).toEqual({ day: 1 });
  });

  it("the schema rejects zero, fractions, unknown periods and oversized values", () => {
    expect(userLimitsSchema.safeParse({ bookingLimits: { day: 0 } }).success).toBe(false);
    expect(userLimitsSchema.safeParse({ bookingLimits: { day: 1.5 } }).success).toBe(false);
    expect(userLimitsSchema.safeParse({ bookingLimits: { hour: 1 } }).success).toBe(false);
    expect(userLimitsSchema.safeParse({ durationLimits: { day: 10_001 } }).success).toBe(false);
    expect(userLimitsSchema.parse({})).toEqual({ bookingLimits: {}, durationLimits: {} });
  });
});
