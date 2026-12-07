import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eventType, instanceSettings, profileSettings, schedule, team, twoFactor, user } from "@/db/schema";
import { createTeamEventType } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { form, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

describe("v0.5.0 schema", () => {
  let teamId: string;
  beforeEach(async () => {
    teamId = await managedWorld(db);
  });

  it("accepts a team-owned schedule", async () => {
    await db.insert(schedule).values({ id: "ts1", teamId, name: "Office hours", timeZone: "UTC", isDefault: true });
    const [row] = await db.select().from(schedule).where(eq(schedule.id, "ts1"));
    expect(row).toMatchObject({ userId: null, teamId });
  });

  it("rejects a schedule with both owners or neither", async () => {
    const both = db.insert(schedule).values({ id: "x1", userId: "ada", teamId, name: "Both", timeZone: "UTC" });
    await expect(both).rejects.toMatchObject({ cause: { code: "23514", constraint: "schedule_owner" } });
    const neither = db.insert(schedule).values({ id: "x2", name: "Neither", timeZone: "UTC" });
    await expect(neither).rejects.toMatchObject({ cause: { code: "23514", constraint: "schedule_owner" } });
  });

  it("keeps one default schedule per user", async () => {
    const dup = db.insert(schedule).values({ id: "d2", userId: "ada", name: "Second", timeZone: "UTC", isDefault: true });
    await expect(dup).rejects.toMatchObject({ cause: { code: "23505", constraint: "schedule_one_default_per_user" } });
  });

  it("deletes a team's schedules with the team", async () => {
    await db.insert(schedule).values({ id: "ts2", teamId, name: "Hours", timeZone: "UTC" });
    await db.delete(team).where(eq(team.id, teamId));
    expect(await db.select().from(schedule).where(eq(schedule.id, "ts2"))).toEqual([]);
  });

  it("defaults limits to empty on profiles and teams", async () => {
    await db.insert(profileSettings).values({ userId: "ada" });
    const [p] = await db.select().from(profileSettings).where(eq(profileSettings.userId, "ada"));
    expect(p).toMatchObject({ bookingLimits: {}, durationLimits: {} });
    const [t] = await db.select().from(team).where(eq(team.id, teamId));
    expect(t).toMatchObject({ bookingLimits: {}, durationLimits: {} });
  });

  it("defaults selective hosts off and the booker limit to null, and bounds the limit to 1..100", async () => {
    const etId = await createTeamEventType(db, who("ada"), teamId, "collective", form());
    const [et] = await db.select().from(eventType).where(eq(eventType.id, etId));
    expect(et).toMatchObject({ allowSelectiveHosts: false, maxActiveBookingsPerBooker: null });
    await db.update(eventType).set({ maxActiveBookingsPerBooker: 100 }).where(eq(eventType.id, etId));
    for (const bad of [0, 101]) {
      await expect(db.update(eventType).set({ maxActiveBookingsPerBooker: bad }).where(eq(eventType.id, etId)))
        .rejects.toMatchObject({ cause: { code: "23514", constraint: "event_type_max_active_per_booker" } });
    }
  });

  it("defaults two-factor off and deletes a two_factor row with its user", async () => {
    const [u] = await db.select().from(user).where(eq(user.id, "eve"));
    expect(u.twoFactorEnabled).toBe(false);
    await db.insert(twoFactor).values({ id: "tf1", userId: "eve", secret: "s", backupCodes: "[]" });
    await db.delete(user).where(eq(user.id, "eve"));
    expect(await db.select().from(twoFactor)).toEqual([]);
  });

  it("defaults instance two-factor enforcement off", async () => {
    await db.insert(instanceSettings).values({ id: 1 }).onConflictDoNothing();
    const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1));
    expect(row.requireTwoFactor).toBe(false);
  });
});
