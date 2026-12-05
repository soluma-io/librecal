import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  type AttributeFilter,
  attribute,
  attributeOption,
  eventType,
  membership,
  memberAttribute,
  routingForm,
  routingFormResponse,
  team,
} from "@/db/schema";
import { testDatabase } from "./helpers";
import { world } from "./team-fixtures";

const { db, close } = testDatabase();
afterAll(close);

describe("v0.8.0 schema", () => {
  let teamId: string;
  beforeEach(async () => {
    teamId = await world(db);
    await db.insert(attribute).values({ id: "a1", teamId, name: "Region", slug: "region", type: "multi_select" });
    await db.insert(attributeOption).values([
      { id: "o1", attributeId: "a1", value: "EMEA" },
      { id: "o2", attributeId: "a1", value: "APAC" },
    ]);
  });

  it("refuses a malformed slug and a repeated slug in one team, and allows it in another team", async () => {
    await expect(db.insert(attribute).values({ id: "a2", teamId, name: "R", slug: "Region", type: "text" }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "attribute_slug_format" } });
    await expect(db.insert(attribute).values({ id: "a2", teamId, name: "R", slug: "region", type: "text" }))
      .rejects.toMatchObject({ cause: { code: "23505", constraint: "attribute_team_slug_idx" } });
    await db.insert(team).values({ id: "t2", name: "Other", slug: "other" });
    await db.insert(attribute).values({ id: "a3", teamId: "t2", name: "Region", slug: "region", type: "text" });
  });

  it("refuses options that differ only in case and values over 100 characters", async () => {
    await expect(db.insert(attributeOption).values({ id: "o3", attributeId: "a1", value: "emea" }))
      .rejects.toMatchObject({ cause: { code: "23505", constraint: "attribute_option_value_idx" } });
    await expect(db.insert(attributeOption).values({ id: "o4", attributeId: "a1", value: "x".repeat(101) }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "attribute_option_value_length" } });
  });

  it("requires exactly one of option and value, and a weight from 1 to 1000", async () => {
    const base = { teamId, userId: "cy", attributeId: "a1" };
    await expect(db.insert(memberAttribute).values({ id: "m1", ...base, optionId: "o1", value: "x" }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "member_attribute_one_value" } });
    await expect(db.insert(memberAttribute).values({ id: "m2", ...base }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "member_attribute_one_value" } });
    await expect(db.insert(memberAttribute).values({ id: "m3", ...base, optionId: "o1", weight: 0 }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "member_attribute_weight_range" } });
    await db.insert(memberAttribute).values({ id: "m4", ...base, optionId: "o1", weight: 1000 });
  });

  it("refuses a repeated option or a second plain value for one member", async () => {
    const base = { teamId, userId: "cy", attributeId: "a1" };
    await db.insert(memberAttribute).values({ id: "m1", ...base, optionId: "o1" });
    await expect(db.insert(memberAttribute).values({ id: "m2", ...base, optionId: "o1" }))
      .rejects.toMatchObject({ cause: { code: "23505", constraint: "member_attribute_option_idx" } });
    await db.insert(memberAttribute).values({ id: "m3", ...base, optionId: "o2" });
    await db.insert(memberAttribute).values({ id: "m4", ...base, value: "a" });
    await expect(db.insert(memberAttribute).values({ id: "m5", ...base, value: "b" }))
      .rejects.toMatchObject({ cause: { code: "23505", constraint: "member_attribute_value_idx" } });
  });

  it("refuses a value for a user who is not a member of the team", async () => {
    await expect(db.insert(memberAttribute).values({ id: "m1", teamId, userId: "eve", attributeId: "a1", optionId: "o1" }))
      .rejects.toMatchObject({ cause: { code: "23503" } });
  });

  it("cascades from the member, the option and the team", async () => {
    await db.insert(memberAttribute).values([
      { id: "m1", teamId, userId: "cy", attributeId: "a1", optionId: "o1" },
      { id: "m2", teamId, userId: "dee", attributeId: "a1", optionId: "o1" },
      { id: "m3", teamId, userId: "dee", attributeId: "a1", optionId: "o2" },
    ]);
    await db.delete(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, "cy")));
    expect((await db.select().from(memberAttribute)).map((r) => r.id).sort()).toEqual(["m2", "m3"]);
    await db.delete(attributeOption).where(eq(attributeOption.id, "o1"));
    expect((await db.select().from(memberAttribute)).map((r) => r.id)).toEqual(["m3"]);
    await db.delete(team).where(eq(team.id, teamId));
    expect(await db.select().from(attribute)).toEqual([]);
    expect(await db.select().from(attributeOption)).toEqual([]);
    expect(await db.select().from(memberAttribute)).toEqual([]);
  });

  it("defaults used_host_fallback to false and round-trips routed hosts and a queue key", async () => {
    await db.insert(routingForm).values({ id: "f1", ownerUserId: "ada", name: "F", fallback: { kind: "message", message: "m" } });
    const base = { formId: "f1", answers: {}, trace: [], action: { kind: "message" as const, message: "m" } };
    await db.insert(routingFormResponse).values({ id: "r1", ...base });
    await db.insert(routingFormResponse).values({
      id: "r2", ...base, routedHosts: [{ userId: "u1", weight: 200 }], usedHostFallback: true, queueKey: "rule1:emea",
    });
    const rows = await db.select().from(routingFormResponse).orderBy(routingFormResponse.id);
    expect(rows[0]).toMatchObject({ usedHostFallback: false, routedHosts: null, queueKey: null });
    expect(rows[1]).toMatchObject({ usedHostFallback: true, routedHosts: [{ userId: "u1", weight: 200 }], queueKey: "rule1:emea" });
  });

  it("defaults event_type.assignee_filter to null and round-trips a filter", async () => {
    const filter: AttributeFilter = {
      match: "all",
      conditions: [{ attributeId: "a1", operator: "in", value: { kind: "options", optionIds: ["o1"] } }],
    };
    await db.insert(eventType).values({ id: "e1", ownerUserId: "ada", title: "T", slug: "t", durationMinutes: 30 });
    await db.insert(eventType).values({ id: "e2", ownerUserId: "ada", title: "U", slug: "u", durationMinutes: 30, assigneeFilter: filter });
    const rows = await db.select().from(eventType).orderBy(eventType.id);
    expect(rows.map((r) => r.assigneeFilter)).toEqual([null, filter]);
  });
});
