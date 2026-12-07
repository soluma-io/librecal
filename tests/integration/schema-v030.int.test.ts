import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bookingReassignment, eventType, holidaySetting, outOfOffice } from "@/db/schema";
import { createTeamEventType } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { form, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

describe("v0.3.0 schema", () => {
  let teamId: string;
  beforeEach(async () => { teamId = await managedWorld(db); });

  it("stores an OOO entry and rejects end <= start and forwarding to oneself", async () => {
    const base = { userId: "cy", startAt: new Date(NOW), endAt: new Date(NOW + 86_400_000) };
    await db.insert(outOfOffice).values({ id: "o1", ...base, reason: "vacation", forwardToUserId: "dee" });
    // drizzle 0.45 wraps pg errors in DrizzleQueryError ("Failed query: …"); the constraint name is on `cause`.
    await expect(db.insert(outOfOffice).values({ id: "o2", ...base, endAt: new Date(NOW) }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "out_of_office_order" } });
    await expect(db.insert(outOfOffice).values({ id: "o3", ...base, forwardToUserId: "cy" }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "out_of_office_not_self" } });
  });

  it("stores holiday settings per user", async () => {
    await db.insert(holidaySetting).values({ userId: "cy", countryCode: "DE", disabledDates: ["2026-12-26"] });
    const [row] = await db.select().from(holidaySetting);
    expect(row.disabledDates).toEqual(["2026-12-26"]);
  });

  it("defaults reschedule_with_same_host to false", async () => {
    const id = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
    const [et] = await db.select().from(eventType);
    expect(et).toMatchObject({ id, rescheduleWithSameHost: false });
  });

  it("exposes the reassignment history table", async () => {
    expect(await db.select().from(bookingReassignment)).toEqual([]);
  });
});
