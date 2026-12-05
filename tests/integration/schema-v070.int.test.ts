import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bookerEmailCode, eventType, eventTypeQuestion, team, teamInviteLink } from "@/db/schema";
import { testDatabase } from "./helpers";
import { world } from "./team-fixtures";

const { db, close } = testDatabase();
afterAll(close);

const soon = new Date(Date.now() + 86_400_000);

describe("v0.7.0 schema", () => {
  let teamId: string;
  let link: { teamId: string; tokenHash: string; encryptedToken: string; expiresAt: Date };
  beforeEach(async () => {
    teamId = await world(db);
    link = { teamId, tokenHash: "h1", encryptedToken: "e", expiresAt: soon };
    await db.insert(eventType).values({ id: "et1", ownerUserId: "ada", title: "T", slug: "t", durationMinutes: 30 });
  });

  it("refuses an owner invite link, max_uses 0 and a repeated token hash", async () => {
    await expect(db.insert(teamInviteLink).values({ id: "l1", ...link, role: "owner" }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "team_invite_link_role" } });
    await expect(db.insert(teamInviteLink).values({ id: "l2", ...link, maxUses: 0 }))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "team_invite_link_uses" } });
    await db.insert(teamInviteLink).values({ id: "l3", ...link, maxUses: 5 });
    await expect(db.insert(teamInviteLink).values({ id: "l4", ...link }))
      .rejects.toMatchObject({ cause: { code: "23505" } });
    const [row] = await db.select().from(teamInviteLink).where(eq(teamInviteLink.id, "l3"));
    expect(row).toMatchObject({ role: "member", uses: 0, createdBy: null });
  });

  it("deletes a team's invite links with the team", async () => {
    await db.insert(teamInviteLink).values({ id: "l1", ...link });
    await db.delete(team).where(eq(team.id, teamId));
    expect(await db.select().from(teamInviteLink)).toEqual([]);
  });

  it("deletes an event type's email codes with it", async () => {
    await db.insert(bookerEmailCode).values({ id: "c1", eventTypeId: "et1", email: "a@b.co", codeHash: "x", expiresAt: soon });
    await db.delete(eventType).where(eq(eventType.id, "et1"));
    expect(await db.select().from(bookerEmailCode)).toEqual([]);
  });

  it("round-trips a multi_email question with a condition", async () => {
    const condition = { questionKey: "topic", operator: "in" as const, value: ["a", "b"] };
    await db.insert(eventTypeQuestion).values({ id: "q1", eventTypeId: "et1", key: "cc", type: "multi_email", label: "CC", condition });
    await db.insert(eventTypeQuestion).values({ id: "q2", eventTypeId: "et1", key: "addr", type: "address", label: "Where" });
    const rows = await db.select().from(eventTypeQuestion).orderBy(eventTypeQuestion.key);
    expect(rows.map((r) => [r.key, r.type, r.condition])).toEqual([["addr", "address", null], ["cc", "multi_email", condition]]);
  });

  it("defaults the new event type columns and bounds the reschedule cutoff", async () => {
    const [row] = await db.select().from(eventType).where(eq(eventType.id, "et1"));
    expect(row).toMatchObject({
      emailDomainRule: null,
      requiresBookerEmailVerification: false,
      hideOrganizerEmail: false,
      rescheduleCutoffMinutes: null,
      splitName: false,
      managedSlugTakeover: false,
    });
    await expect(db.update(eventType).set({ rescheduleCutoffMinutes: 0 }).where(eq(eventType.id, "et1")))
      .rejects.toMatchObject({ cause: { code: "23514", constraint: "event_type_reschedule_cutoff_range" } });
    await db.update(eventType).set({ rescheduleCutoffMinutes: 43200, emailDomainRule: { mode: "allow", domains: ["x.io"] } }).where(eq(eventType.id, "et1"));
  });

  it("makes teams public by default and gives attendees optional split names", async () => {
    const [t] = await db.select().from(team).where(eq(team.id, teamId));
    expect(t.isPrivate).toBe(false);
    const cols = await db.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'attendee' AND column_name IN ('first_name','last_name')`);
    expect(cols.rows.length).toBe(2);
  });
});
