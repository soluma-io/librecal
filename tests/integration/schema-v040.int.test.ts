import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eventType, eventTypeHost, eventTypeHostGroup } from "@/db/schema";
import { createTeamEventType } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { form, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

describe("v0.4.0 schema", () => {
  let teamId: string;
  let etId: string;
  beforeEach(async () => {
    teamId = await managedWorld(db);
    etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  });

  it("defaults the round-robin distribution options", async () => {
    const [et] = await db.select().from(eventType).where(eq(eventType.id, etId));
    expect(et).toMatchObject({
      roundRobinOrdering: "weighted_load",
      roundRobinWeightsEnabled: true,
      roundRobinReset: "rolling",
      roundRobinBasis: "start",
      roundRobinIncludeNoShows: true,
      roundRobinAdjustNewHosts: false,
      roundRobinMaxLead: null,
    });
  });

  it("accepts a max lead of 1..1000 and rejects anything else", async () => {
    await db.update(eventType).set({ roundRobinMaxLead: 1000 }).where(eq(eventType.id, etId));
    for (const bad of [0, 1001]) {
      await expect(db.update(eventType).set({ roundRobinMaxLead: bad }).where(eq(eventType.id, etId)))
        .rejects.toMatchObject({ cause: { code: "23514", constraint: "event_type_round_robin_max_lead" } });
    }
  });

  it("sets a host's group to null when the group is deleted", async () => {
    await db.insert(eventTypeHostGroup).values({ id: "g1", eventTypeId: etId, name: "Sales" });
    await db.insert(eventTypeHost).values({ eventTypeId: etId, userId: "cy", groupId: "g1" });
    await db.delete(eventTypeHostGroup).where(eq(eventTypeHostGroup.id, "g1"));
    const [row] = await db.select().from(eventTypeHost).where(eq(eventTypeHost.userId, "cy"));
    expect(row.groupId).toBeNull();
  });

  it("cascades groups with their event type", async () => {
    await db.insert(eventTypeHostGroup).values({ id: "g2", eventTypeId: etId, name: "Support", position: 1 });
    await db.delete(eventType).where(eq(eventType.id, etId));
    expect(await db.select().from(eventTypeHostGroup)).toEqual([]);
  });

  it("stamps new hosts with added_at and backfills existing hosts to epoch", async () => {
    await db.insert(eventTypeHost).values({ eventTypeId: etId, userId: "cy" });
    const [fresh] = await db.select().from(eventTypeHost);
    expect(fresh.addedAt.getTime()).toBeGreaterThan(Date.parse("2020-01-01"));
    // The backfill statement appended to the migration.
    await db.execute(sql`UPDATE "event_type_host" SET "added_at" = 'epoch'`);
    const [row] = await db.select().from(eventTypeHost);
    expect(row.addedAt.getTime()).toBe(0);
  });

  it("indexes booking_host by user", async () => {
    const res = await db.execute(sql`SELECT 1 FROM pg_indexes WHERE tablename = 'booking_host' AND indexname = 'booking_host_user_idx'`);
    expect(res.rows).toHaveLength(1);
  });
});
