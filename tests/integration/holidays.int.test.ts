import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schedule, scheduleRule } from "@/db/schema";
import { explainDay } from "@/features/bookings/server/explain";
import { getAvailableSlots } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createEventType } from "@/features/event-types/server/service";
import { getHolidaySetting, saveHolidaySetting } from "@/features/out-of-office/server/holidays";
import { testDatabase } from "./helpers";
import { form, person, world } from "./team-fixtures";

const { db, close } = testDatabase();
afterAll(close);

// The action reads the session and the shared database handle; both are replaced here.
const session = vi.hoisted(() => ({ userId: "cy" }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.userId }) }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const NOW = Date.parse("2026-12-01T00:00:00Z");
const day = (date: string) => ({ start: Date.parse(`${date}T00:00:00Z`), end: Date.parse(`${date}T00:00:00Z`) + 86_400_000 });

async function target() {
  const t = await resolveBookingTarget(db, { username: "cy", slug: "own" });
  if (!t) throw new Error("no target");
  return t;
}
async function slots(date: string) {
  const t = await target();
  return getAvailableSlots(db, { host: t.host, eventType: t.eventType, durationMin: 30, window: day(date), now: NOW });
}

beforeEach(async () => {
  await world(db);
  // world() creates cy in UTC; the holiday rules follow the host's profile zone.
  await db.execute(sql`UPDATE "user" SET time_zone = 'Europe/Berlin' WHERE id = 'cy'`);
  await createEventType(db, "cy", form({ slug: "own" }));
  session.userId = "cy";
});

describe("public holidays (AVL-010)", () => {
  it("blocks the holiday, explains it as ooo, and gives it back when the date is disabled", async () => {
    // Fri 2026-12-25: cy's default schedule is UTC weekdays, inside Berlin's holiday.
    expect((await slots("2026-12-25")).length).toBeGreaterThan(0);
    await saveHolidaySetting(db, "cy", { countryCode: "DE", disabledDates: [] });
    expect(await slots("2026-12-25")).toEqual([]);
    const t = await target();
    const explained = await explainDay(db, { host: t.host, eventType: t.eventType, date: "2026-12-25", now: NOW });
    expect(explained.slots.length).toBeGreaterThan(0);
    expect(new Set(explained.slots.map((s) => s.status))).toEqual(new Set(["ooo"]));

    await saveHolidaySetting(db, "cy", { countryCode: "DE", disabledDates: ["2026-12-25"] });
    expect((await slots("2026-12-25")).length).toBeGreaterThan(0);
  });

  it("turning the country off removes the setting", async () => {
    await saveHolidaySetting(db, "cy", { countryCode: "DE", disabledDates: ["2026-12-25"] });
    expect(await getHolidaySetting(db, "cy")).toEqual({ countryCode: "DE", disabledDates: ["2026-12-25"] });
    await saveHolidaySetting(db, "cy", { countryCode: null, disabledDates: [] });
    expect(await getHolidaySetting(db, "cy")).toEqual({ countryCode: null, disabledDates: [] });
  });

  it("leaves a user with no setting, and other users, unaffected", async () => {
    await person(db, "fay", "Fay", { timeZone: "Europe/Berlin" });
    await saveHolidaySetting(db, "fay", { countryCode: "DE", disabledDates: [] });
    expect((await slots("2026-12-25")).length).toBeGreaterThan(0);
  });

  it("follows Berlin midnight, not the schedule's New York midnight", async () => {
    await saveHolidaySetting(db, "cy", { countryCode: "DE", disabledDates: [] });
    const [sched] = await db.select().from(schedule).where(eq(schedule.userId, "cy"));
    await db.update(schedule).set({ timeZone: "America/New_York" }).where(eq(schedule.id, sched!.id));
    await db.delete(scheduleRule).where(eq(scheduleRule.scheduleId, sched!.id));
    // Thursday 24 Dec, 17:00-19:00 New York = 22:00-00:00 UTC = 23:00-01:00 Berlin.
    await db.insert(scheduleRule).values({ id: "r-thu", scheduleId: sched!.id, weekday: 4, startTime: "17:00", endTime: "19:00" });
    const starts = (await slots("2026-12-24")).map((s) => new Date(s.start).toISOString().slice(11, 16));
    // Before Berlin midnight (23:00Z) the 24th is a normal working day; from then on it is the 25th.
    expect(starts).toEqual(["22:00", "22:30"]);
  });

  it("another user cannot change cy's holiday setting through the action", async () => {
    const { saveHolidaysAction } = await import("@/features/out-of-office/server/holiday-actions");
    await person(db, "eve2", "Eve");
    session.userId = "eve2";
    const fd = new FormData();
    fd.set("countryCode", "DE");
    fd.set("userId", "cy"); // ignored: the action only ever writes the signed-in user's row
    const result = await saveHolidaysAction({ status: "idle" }, fd);
    expect(result.status).toBe("success");
    expect(await getHolidaySetting(db, "cy")).toEqual({ countryCode: null, disabledDates: [] });
    expect(await getHolidaySetting(db, "eve2")).toEqual({ countryCode: "DE", disabledDates: [] });

    const bad = new FormData();
    bad.set("countryCode", "ZZ");
    expect((await saveHolidaysAction({ status: "idle" }, bad)).status).toBe("error");
  });
});
