import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { attendee, booking, eventType, user, webhookDelivery } from "@/db/schema";
import { createWebhook } from "@/features/webhooks/server/service";
import { createBookingProcessHandler } from "@/jobs/booking-process";
import { createCipher } from "@/lib/crypto/encryption";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const cipher = createCipher({ current: Buffer.alloc(32, 9).toString("base64") });
const NOW = Date.parse("2026-10-01T08:00:00Z");
const START = new Date("2026-10-05T10:00:00Z");
const APP = "https://cal.example.com";

/** Bob was the organizer; the booking now belongs to Ada (TEAM-011). */
async function seed() {
  await resetDatabase(db);
  await db.execute(sql`TRUNCATE "booking", "event_type", "webhook" CASCADE`);
  await db.insert(user).values([
    { id: "ada", name: "Ada", email: "ada@example.com", username: "ada", emailVerified: true, timeZone: "UTC" },
    { id: "bob", name: "Bob", email: "bob@example.com", username: "bob", emailVerified: true, timeZone: "Europe/Berlin", locale: "de" },
  ]);
  await db.insert(eventType).values({ id: "et1", ownerUserId: "ada", title: "Intro", slug: "intro", durationMinutes: 30 });
  await db.insert(booking).values({
    id: "b1",
    uid: "uid-b1",
    manageTokenHash: "never-sent",
    icalUid: "ical-b1",
    eventTypeId: "et1",
    organizerId: "ada",
    status: "accepted",
    sequence: 1,
    title: "Intro with Grace",
    startAt: START,
    endAt: new Date(START.getTime() + 30 * 60_000),
    timeZone: "UTC",
  });
  await db.insert(attendee).values({ id: "a1", bookingId: "b1", name: "Grace", email: "grace@example.com", timeZone: "UTC" });
}

async function run(data: Record<string, unknown>) {
  const emails: { to: string; template: string; props: Record<string, unknown> }[] = [];
  const jobs: { key: string; payload: Record<string, unknown> }[] = [];
  const ids: string[] = [];
  const integrations = { db, env: { APP_URL: APP }, cipher, fetchFor: () => fetch, now: () => NOW, onCredentialInvalid: async () => undefined } as never;
  await createBookingProcessHandler({
    db,
    cipher,
    appUrl: APP,
    authSecret: "s".repeat(32),
    integrations,
    now: () => NOW,
    enqueueEmail: async (email, id) => void (emails.push(email as never), ids.push(id)),
    enqueueJob: async (key, payload) => void jobs.push({ key, payload: payload as never }),
  })([{ id: "j1", data, retryCount: 0, retryLimit: 5 }]);
  return { emails, jobs, ids };
}

describe("reassignment side effects (TEAM-011)", () => {
  beforeEach(seed);

  it("tells the attendee and new host, and hands the previous host a cancellation", async () => {
    const out = await run({ bookingId: "b1", event: "reassigned", previousOrganizerId: "bob" });
    expect(out.emails.map((e) => [e.to, e.template])).toEqual([
      ["grace@example.com", "booking-scheduled"],
      ["ada@example.com", "booking-scheduled"],
      ["bob@example.com", "booking-cancelled"],
    ]);
    const away = out.emails[2].props;
    expect(away).toMatchObject({ cancelledBy: "system", reason: "Handed over to Ada.", timeZone: "Europe/Berlin", audience: "host" });
    expect((away.ics as { method: string; content: string }).method).toBe("CANCEL");
    expect((away.ics as { content: string }).content).toContain("UID:ical-b1@cal.example.com");
    expect(new Set(out.ids).size).toBe(3);
  });

  it("sends no handed-over mail without a previous host, or when the previous host is the organizer", async () => {
    expect((await run({ bookingId: "b1", event: "reassigned" })).emails).toHaveLength(2);
    expect((await run({ bookingId: "b1", event: "reassigned", previousOrganizerId: "ada" })).emails).toHaveLength(2);
  });

  it("emits BOOKING_REASSIGNED only to webhooks subscribed to it", async () => {
    const subscribed = await createWebhook(db, cipher, "ada", { url: "https://hooks.example.com/a", eventTypeId: null, triggers: ["BOOKING_REASSIGNED"] as never });
    await createWebhook(db, cipher, "ada", { url: "https://hooks.example.com/b", eventTypeId: null, triggers: ["BOOKING_CREATED"] as never });
    const out = await run({ bookingId: "b1", event: "reassigned", previousOrganizerId: "bob" });
    expect(out.jobs.filter((j) => j.key === "webhookDeliver")).toHaveLength(1);
    const rows = await db.select().from(webhookDelivery);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ webhookId: subscribed.id, trigger: "BOOKING_REASSIGNED" });
  });
});
