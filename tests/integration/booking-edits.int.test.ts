import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attendee, booking, bookingReference, webhookDelivery } from "@/db/schema";
import { addGuests, changeLocation, type EditHook } from "@/features/bookings/server/edit";
import { cancelByHost, createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { connectAccount } from "@/features/calendars/server/connections";
import type { IntegrationDeps } from "@/features/calendars/server/credentials";
import { createEventType } from "@/features/event-types/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { createWebhook } from "@/features/webhooks/server/service";
import { createBookingProcessHandler } from "@/jobs/booking-process";
import { resetApiRates } from "@/lib/api/auth";
import { createCipher } from "@/lib/crypto/encryption";
import { parseEnv } from "@/lib/env";
import { getProvider } from "@/lib/integrations/registry";
import { createFakeGoogle } from "./fakes/providers";
import { testDatabase } from "./helpers";
import { apiAuth, type ApiAuth, booker, form, manager, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

/** Changing the location of, and adding guests to, an existing booking (BKG-016). */

const { db, close } = testDatabase();
afterAll(close);

const queued = vi.hoisted(() => ({ jobs: [] as { key: string; payload: Record<string, unknown> }[] }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));
vi.mock("@/lib/jobs/enqueue", () => ({
  enqueue: async (key: string, payload: Record<string, unknown>) => {
    queued.jobs.push({ key, payload });
    return "job";
  },
}));

const { PATCH: patchLocation } = await import("@/app/api/v1/bookings/[uid]/location/route");
const { POST: postGuests } = await import("@/app/api/v1/bookings/[uid]/guests/route");

const APP = "https://cal.example.com";
const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });
const env = parseEnv({
  DATABASE_URL: "postgres://x@localhost/x",
  APP_URL: APP,
  AUTH_SECRET: "x".repeat(32),
  ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  SMTP_HOST: "localhost",
  SMTP_FROM: "t@x.test",
  GOOGLE_CLIENT_ID: "gid",
  GOOGLE_CLIENT_SECRET: "gsecret",
});

let google: ReturnType<typeof createFakeGoogle>;
const integrations = (): IntegrationDeps => ({ db, env, cipher: createCipher({ current: env.ENCRYPTION_KEY }), fetchFor: () => google.fetch, now: () => NOW, onCredentialInvalid: async () => undefined });

/** Runs a booking job like the worker, returning what it queued. */
async function process(data: Record<string, unknown>) {
  const emails: { to: string; template: string; props: Record<string, unknown> }[] = [];
  const ids: string[] = [];
  const jobs: { key: string; payload: Record<string, unknown> }[] = [];
  await createBookingProcessHandler({
    db,
    cipher,
    appUrl: APP,
    authSecret: "s".repeat(32),
    integrations: integrations(),
    now: () => NOW,
    enqueueEmail: async (email, id) => void (emails.push(email as never), ids.push(id)),
    enqueueJob: async (key, payload) => void jobs.push({ key, payload: payload as never }),
  })([{ id: "j1", data, retryCount: 0, retryLimit: 5 }]);
  return { emails, ids, jobs };
}

type Process = { bookingId: string; event: string; change?: string; addedAttendeeIds?: string[]; previousLocation?: { kind: string; value: string | null } | null };
let processed: Process[];
const locationHook: EditHook<{ kind: string; value: string | null } | null> = async (_tx, row, previous) => void processed.push({ bookingId: row.id, event: "updated", change: "location", previousLocation: previous });
const guestsHook: EditHook<(typeof attendee.$inferSelect)[]> = async (_tx, row, added) => void processed.push({ bookingId: row.id, event: "updated", change: "guests", addedAttendeeIds: added.map((a) => a.id) });

const LOCATIONS = [
  { kind: "in_person", value: "1 Main St" },
  { kind: "link", value: "https://meet.example.com/x" },
];

let n = 0;
async function bookOn(target: Parameters<typeof resolveBookingTarget>[1], start: number, guests: string[] = [], location: { kind: "in_person"; value: string } | null = { kind: "in_person", value: "1 Main St" }) {
  const t = (await resolveBookingTarget(db, target))!;
  n += 1;
  const created = await createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests, location, now: NOW });
  return created.booking;
}

let adas: typeof booking.$inferSelect;
let teamCy: typeof booking.$inferSelect;
let seated: typeof booking.$inferSelect;

beforeEach(async () => {
  processed = [];
  queued.jobs.length = 0;
  n = 0;
  google = createFakeGoogle();
  const teamId = await world(db);
  await manager(db, teamId, "ada");
  await manager(db, teamId, "bob");
  await createEventType(db, "ada", form({ title: "Ada", slug: "ada-ev", maxGuests: 2, locations: LOCATIONS }));
  await createEventType(db, "ada", form({ title: "Seats", slug: "seats", seatsPerSlot: 3 }));
  await connectAccount(integrations(), { userId: "ada", provider: getProvider("google"), label: "ada@example.com", payload: { accessToken: "at", refreshToken: "rt", expiresAt: NOW + 3_600_000 } });
  adas = await bookOn({ username: "ada", slug: "ada-ev" }, MON("09:00"), ["g@example.com"]);
  seated = await bookOn({ username: "ada", slug: "seats" }, MON("11:00"), [], null);
  const rr = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "rr-cy" }));
  await setHosts(db, who("ada"), teamId, rr, {
    hosts: [{ userId: "cy", isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  teamCy = await bookOn({ team: "acme", slug: "rr-cy" }, MON("13:00"));
  await process({ bookingId: adas.id, event: "created" });
});

const row = async (id: string) => (await db.select().from(booking).where(eq(booking.id, id)))[0];
const guestsOf = async (id: string) => (await db.select().from(attendee).where(eq(attendee.bookingId, id))).filter((a) => a.isGuest).map((a) => a.email).toSorted();
const googleEvents = () => google.events.get("primary@example.com")!;
const LINK = { kind: "link", value: "https://meet.example.com/new" } as const;

describe("changing a location (BKG-016)", () => {
  it("bumps the sequence, queues one update job, and the job updates the calendar event in place and fires LOCATION_UPDATED", async () => {
    const hook = await createWebhook(db, cipher, "ada", { url: "https://hooks.example.com/a", eventTypeId: null, triggers: ["LOCATION_UPDATED"] as never });
    expect(googleEvents()).toHaveLength(1);
    const out = await changeLocation(db, {
      actorId: who("ada"),
      bookingId: adas.id,
      location: LINK,
      now: NOW,
      onCommit: locationHook,
    });
    expect(out).toMatchObject({ locationKind: "link", locationValue: LINK.value, sequence: adas.sequence + 1, uid: adas.uid });
    expect(processed).toEqual([{ bookingId: adas.id, event: "updated", change: "location", previousLocation: { kind: "in_person", value: "1 Main St" } }]);

    const result = await process(processed[0]);
    expect(googleEvents()).toHaveLength(1);
    expect(google.stats).toMatchObject({ inserts: 1, patches: 1 });
    expect(googleEvents()[0]).toMatchObject({ location: LINK.value });
    expect(result.emails.map((e) => e.template)).toEqual(["workflow", "workflow", "workflow"]);

    const [delivery] = await db.select().from(webhookDelivery);
    expect(await db.select().from(webhookDelivery)).toHaveLength(1);
    expect(delivery).toMatchObject({ webhookId: hook.id, trigger: "LOCATION_UPDATED" });
    expect((delivery.payload as { payload: { booking: Record<string, unknown> } }).payload.booking).toMatchObject({
      uid: adas.uid,
      location: { kind: "link", value: LINK.value },
      previousLocation: { kind: "in_person", value: "1 Main St" },
    });
    expect(result.jobs.filter((j) => j.key === "webhookDeliver")).toHaveLength(1);
    expect(await db.select().from(bookingReference)).toHaveLength(1);
  });

  it("picks one of the event type's own locations by index", async () => {
    const out = await changeLocation(db, {
      actorId: who("ada"),
      bookingId: adas.id,
      location: { index: 1 },
      now: NOW,
      onCommit: locationHook,
    });
    expect(out).toMatchObject({ locationKind: "link", locationValue: "https://meet.example.com/x" });
    await expect(
      changeLocation(db, {
        actorId: who("ada"),
        bookingId: adas.id,
        location: { index: 7 },
        now: NOW,
        onCommit: locationHook,
      }),
    ).rejects.toMatchObject({ field: "location" });
    await expect(
      changeLocation(db, {
        actorId: who("ada"),
        bookingId: adas.id,
        location: { kind: "link", value: "http://insecure.example.com" },
        now: NOW,
        onCommit: locationHook,
      }),
    ).rejects.toMatchObject({ field: "location" });
  });

  it("two changes queue two update emails for the attendee, with different job ids", async () => {
    await changeLocation(db, {
      actorId: who("ada"),
      bookingId: adas.id,
      location: LINK,
      now: NOW,
      onCommit: locationHook,
    });
    const first = await process(processed[0]);
    await changeLocation(db, {
      actorId: who("ada"),
      bookingId: adas.id,
      location: { kind: "in_person", value: "2 Side St" },
      now: NOW,
      onCommit: locationHook,
    });
    const second = await process(processed[1]);
    expect(await row(adas.id)).toMatchObject({ sequence: adas.sequence + 2 });
    const toBooker = (r: Awaited<ReturnType<typeof process>>) => r.emails.map((e, i) => ({ to: e.to, id: r.ids[i] })).filter((e) => e.to === "b1@example.com");
    expect(toBooker(first)).toHaveLength(1);
    expect(toBooker(second)).toHaveLength(1);
    expect(toBooker(first)[0].id).not.toBe(toBooker(second)[0].id);
  });

  it("lets only hosts and team managers change it, and refuses a past, cancelled or seated booking", async () => {
    await expect(
      changeLocation(db, { actorId: who("bob"), bookingId: adas.id, location: LINK, now: NOW, onCommit: locationHook }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      changeLocation(db, {
        actorId: who("bob"),
        bookingId: teamCy.id,
        location: LINK,
        now: NOW,
        onCommit: locationHook,
      }),
    ).resolves.toMatchObject({ locationValue: LINK.value });
    await expect(
      changeLocation(db, {
        actorId: who("dee"),
        bookingId: teamCy.id,
        location: LINK,
        now: NOW,
        onCommit: locationHook,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      changeLocation(db, {
        actorId: who("cy"),
        bookingId: teamCy.id,
        location: { kind: "phone_host", value: "+14155550100" },
        now: NOW,
        onCommit: locationHook,
      }),
    ).resolves.toMatchObject({ locationKind: "phone_host" });

    await expect(
      changeLocation(db, {
        actorId: who("ada"),
        bookingId: adas.id,
        location: LINK,
        now: MON("20:00"),
        onCommit: locationHook,
      }),
    ).rejects.toMatchObject({ code: "IN_PAST" });
    await expect(
      changeLocation(db, {
        actorId: who("ada"),
        bookingId: seated.id,
        location: LINK,
        now: NOW,
        onCommit: locationHook,
      }),
    ).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    await cancelByHost(db, { hostId: "ada", bookingId: adas.id, now: NOW });
    await expect(
      changeLocation(db, { actorId: who("ada"), bookingId: adas.id, location: LINK, now: NOW, onCommit: locationHook }),
    ).rejects.toMatchObject({ code: "ALREADY_CANCELLED" });
    expect(processed.map((p) => p.bookingId)).toEqual([teamCy.id, teamCy.id]);
  });
});

describe("adding guests (BKG-016)", () => {
  it("adds only the new addresses, lower-cased, and refuses going over maxGuests", async () => {
    const added = await addGuests(db, {
      actorId: who("ada"),
      bookingId: adas.id,
      emails: ["G@example.com", "New@Example.com", "new@example.com"],
      now: NOW,
      onCommit: guestsHook,
    });
    expect(added.map((a) => [a.email, a.isGuest, a.timeZone, a.locale])).toEqual([["new@example.com", true, "UTC", "en"]]);
    expect(await guestsOf(adas.id)).toEqual(["g@example.com", "new@example.com"]);
    expect(await row(adas.id)).toMatchObject({ sequence: adas.sequence + 1 });
    expect(processed).toEqual([{ bookingId: adas.id, event: "updated", change: "guests", addedAttendeeIds: [added[0].id] }]);

    await expect(
      addGuests(db, {
        actorId: who("ada"),
        bookingId: adas.id,
        emails: ["third@example.com"],
        now: NOW,
        onCommit: guestsHook,
      }),
    ).rejects.toMatchObject({ code: "TOO_MANY_GUESTS" });
    expect(await guestsOf(adas.id)).toEqual(["g@example.com", "new@example.com"]);
    // Nothing new: nothing changes and no job is queued.
    expect(
      await addGuests(db, {
        actorId: who("ada"),
        bookingId: adas.id,
        emails: ["g@example.com"],
        now: NOW,
        onCommit: guestsHook,
      }),
    ).toEqual([]);
    expect(processed).toHaveLength(1);
  });

  it("the job confirms the added guest, updates the others, and emits no webhook", async () => {
    await createWebhook(db, cipher, "ada", { url: "https://hooks.example.com/a", eventTypeId: null, triggers: ["LOCATION_UPDATED", "BOOKING_CREATED"] as never });
    await addGuests(db, {
      actorId: who("ada"),
      bookingId: adas.id,
      emails: ["new@example.com"],
      now: NOW,
      onCommit: guestsHook,
    });
    const out = await process(processed[0]);
    expect(Object.fromEntries(out.emails.map((e) => [e.to, e.template]))).toEqual({
      "b1@example.com": "workflow",
      "g@example.com": "workflow",
      "new@example.com": "booking-scheduled",
      "ada@example.com": "workflow",
    });
    expect(googleEvents()[0]).toMatchObject({ attendees: expect.arrayContaining([expect.objectContaining({ email: "new@example.com" })]) });
    expect(google.stats.patches).toBe(1);
    expect(await db.select().from(webhookDelivery)).toHaveLength(0);
  });

  it("is refused for outsiders, members who aren't hosts, and seated bookings", async () => {
    await expect(
      addGuests(db, {
        actorId: who("eve"),
        bookingId: adas.id,
        emails: ["x@example.com"],
        now: NOW,
        onCommit: guestsHook,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      addGuests(db, {
        actorId: who("dee"),
        bookingId: teamCy.id,
        emails: ["x@example.com"],
        now: NOW,
        onCommit: guestsHook,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      addGuests(db, {
        actorId: who("ada"),
        bookingId: seated.id,
        emails: ["x@example.com"],
        now: NOW,
        onCommit: guestsHook,
      }),
    ).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    await expect(
      addGuests(db, {
        actorId: who("bob"),
        bookingId: teamCy.id,
        emails: ["x@example.com"],
        now: NOW,
        onCommit: guestsHook,
      }),
    ).resolves.toHaveLength(1);
  });
});

describe("the REST API (BKG-016)", () => {
  const send = (handler: typeof patchLocation | typeof postGuests, method: string, key: ApiAuth, uid: string, body: unknown) =>
    handler(
      new Request(`https://cal.test/api/v1/bookings/${uid}`, { method, headers: { ...key, "content-type": "application/json" }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ uid }) } as never,
    );

  beforeEach(() => {
    resetApiRates();
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });
  afterEach(() => vi.useRealTimers());

  it("answers 200 with the new location and guests, and queues the update jobs", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const loc = await send(patchLocation, "PATCH", key, adas.uid, { kind: "link", value: "https://meet.example.com/api" });
    expect(loc.status).toBe(200);
    expect((await loc.json()).data.location).toMatchObject({ kind: "link", value: "https://meet.example.com/api" });
    const guests = await send(postGuests, "POST", key, adas.uid, { emails: ["Api@Example.com"] });
    expect(guests.status).toBe(200);
    expect((await guests.json()).data.attendees.map((a: { email: string }) => a.email)).toContain("api@example.com");
    expect(queued.jobs.filter((j) => j.key === "bookingProcess").map((j) => [j.payload.event, j.payload.change])).toEqual([["updated", "location"], ["updated", "guests"]]);
    expect(queued.jobs[0].payload.previousLocation).toEqual({ kind: "in_person", value: "1 Main St" });
  });

  it("lets a team manager edit a teammate's booking and answers with it", async () => {
    const res = await send(patchLocation, "PATCH", await apiAuth(db, "bob", ["bookings:create"]), teamCy.uid, { kind: "in_person", value: "Team HQ" });
    expect(res.status).toBe(200);
    expect((await res.json()).data.location).toMatchObject({ value: "Team HQ" });
  });

  it("answers 404 for another user's booking, 403 for a key without bookings:create, 400 for a bad body, 409 when seated", async () => {
    expect((await send(patchLocation, "PATCH", await apiAuth(db, "eve", ["bookings:create"]), adas.uid, LINK)).status).toBe(404);
    expect((await send(postGuests, "POST", await apiAuth(db, "dee", ["bookings:create"]), teamCy.uid, { emails: ["x@example.com"] })).status).toBe(404);
    expect((await send(patchLocation, "PATCH", await apiAuth(db, "ada", ["bookings:write"]), adas.uid, LINK)).status).toBe(403);
    expect((await send(postGuests, "POST", await apiAuth(db, "ada", ["bookings:write"]), adas.uid, { emails: ["x@example.com"] })).status).toBe(403);
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    expect((await send(patchLocation, "PATCH", key, adas.uid, { kind: "link", value: "http://nope.example.com" })).status).toBe(400);
    expect((await send(postGuests, "POST", key, adas.uid, { emails: [] })).status).toBe(400);
    expect((await send(postGuests, "POST", key, seated.uid, { emails: ["x@example.com"] })).status).toBe(409);
    expect((await send(postGuests, "POST", key, adas.uid, { emails: ["a@example.com", "b@example.com", "c@example.com"] })).status).toBe(409);
    expect(queued.jobs).toHaveLength(0);
  });

  it("counts each guest address against the guest limit", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    let last = 200;
    for (let i = 0; i < 12 && last === 200; i += 1) {
      last = (await send(postGuests, "POST", key, adas.uid, { emails: ["same@example.com"] })).status;
    }
    expect(last).toBe(429);
  });
});
