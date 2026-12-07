import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, membership } from "@/db/schema";
import { apiBookingTarget } from "@/features/api/server/booking-create";
import { BookingFailure } from "@/features/bookings/server/core";
import { createBooking } from "@/features/bookings/server/create";
import { hostCreateBooking } from "@/features/bookings/server/host-booking";
import { createEventType } from "@/features/event-types/server/service";
import { saveUserLimits } from "@/features/settings/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, type ApiAuth, booker, form, manager, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

const ADMINS = new Set(["ada"]);
/** The person acting, as a signed-in session would carry them (the server admins among them as admins). */
const who = (id: string): TeamActor => ({ id, role: ADMINS.has(id) ? "admin" : "user" });

/** A host books any time, outside their availability (BKG-017). */

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/security/public-limits", async (orig) => ({ ...(await orig<typeof import("@/lib/security/public-limits")>()), clientIp: () => "203.0.113.7" }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));
vi.mock("@/lib/crypto/encryption", async (orig) => ({ ...(await orig<typeof import("@/lib/crypto/encryption")>()), cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }) }));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => "job" }));

const { POST: create } = await import("@/app/api/v1/bookings/route");

const SAT = (hhmm: string) => Date.parse(`2026-10-10T${hhmm}:00Z`);
const deps = { cipher: { encrypt: (s: string) => s, decrypt: (s: string) => s } as never, enqueue: (async () => "job") as never, now: NOW };


let counter = 0;
function post(key: ApiAuth, body: unknown) {
  return create(
    new Request("https://cal.test/api/v1/bookings", {
      method: "POST",
      headers: { ...key, "content-type": "application/json", "idempotency-key": `k${++counter}` },
      body: JSON.stringify(body),
    }),
  );
}
const attendee = (email = "grace@example.com") => ({ name: "Grace", email, timeZone: "UTC" });
const iso = (ms: number) => new Date(ms).toISOString();

const ids: Record<string, string> = {};

/** Books through the service as `actor`, the way the API does for a personal or team type. */
async function bookAs(actorId: string, eventTypeId: string, start: number, anyTime: boolean, email = "grace@example.com") {
  // ada's own event types, or the team's (looked up as bob, who is in the team).
  const target = ((await apiBookingTarget(db, { id: "ada", role: "admin" }, eventTypeId)) ?? (await apiBookingTarget(db, { id: "bob", role: "user" }, eventTypeId)))!;
  return createBooking(db, {
    host: target.host,
    eventType: target.eventType,
    start,
    durationMin: 30,
    booker: { ...booker(), email },
    guests: [],
    now: NOW,
    actor: { userId: actorId },
    ...(anyTime && { anyTime: { actor: who(actorId) } }),
    ...(target.hosts && { hosts: target.hosts, hostsLabel: target.displayName }),
  });
}

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (error) {
    if (error instanceof BookingFailure) return error.detail ? `${error.code}:${error.detail}` : error.code;
    throw error;
  }
};

describe("host books any time (BKG-017)", () => {
  let teamId = "";
  beforeEach(async () => {
    teamId = await world(db); // ada is a server admin outside the team, bob its manager
    await adminActor(db, "ada");
    await manager(db, teamId, "bob");
    resetApiRates();
    counter = 0;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    ids.intro = await createEventType(db, "ada", form(), { defaultReminder: false });
  });
  afterEach(() => vi.useRealTimers());

  it("books on a Saturday evening with anyTime; the same booking without it is slot_unavailable", async () => {
    expect(await failure(bookAs("ada", ids.intro, SAT("21:00"), false))).toBe("SLOT_UNAVAILABLE:outside_working_hours");
    expect(await failure(bookAs("ada", ids.intro, SAT("21:00"), true))).toBe("OK");
  });

  it("never lifts another booking: ada cannot book over her own, even with anyTime", async () => {
    expect(await failure(bookAs("ada", ids.intro, SAT("21:00"), true))).toBe("OK");
    expect(await failure(bookAs("ada", ids.intro, SAT("21:00"), true, "other@example.com"))).toBe("SLOT_UNAVAILABLE:booking_conflict");
    expect(await db.select().from(booking)).toHaveLength(1);
  });

  it("two concurrent anyTime bookings of one slot give one success and one failure", async () => {
    const results = await Promise.all([
      failure(bookAs("ada", ids.intro, SAT("22:00"), true, "a@example.com")),
      failure(bookAs("ada", ids.intro, SAT("22:00"), true, "b@example.com")),
    ]);
    expect(results.toSorted()).toEqual(["OK", "SLOT_UNAVAILABLE:booking_conflict"]);
    expect(await db.select().from(booking)).toHaveLength(1);
  });

  it("still refuses a time in the past", async () => {
    expect(await failure(bookAs("ada", ids.intro, NOW - 3_600_000, true))).toBe("SLOT_UNAVAILABLE:outside_window");
  });

  it("books within a booking limit that is already reached (event and user scope)", async () => {
    ids.capped = await createEventType(db, "ada", form({ slug: "capped", title: "Capped", bookingLimits: { day: 1 } }), { defaultReminder: false });
    await saveUserLimits(db, "ada", { bookingLimits: { day: 1 }, durationLimits: {} });
    expect(await failure(bookAs("ada", ids.capped, MON("09:00"), false))).toBe("OK");
    expect(await failure(bookAs("ada", ids.capped, MON("10:00"), false, "x@example.com"))).toBe("SLOT_UNAVAILABLE:limit_reached");
    expect(await failure(bookAs("ada", ids.capped, MON("10:00"), true, "x@example.com"))).toBe("OK");
  });

  it("only the owner, a host, a team manager or an admin may use anyTime", async () => {
    expect(await failure(bookAs("bob", ids.intro, SAT("21:00"), true))).toBe("NOT_FOUND");
    expect(await db.select().from(booking)).toHaveLength(0);

    const et = await createTeamEventType(db, who("bob"), teamId, "round_robin", form({ slug: "demo", title: "demo" }));
    await setHosts(db, who("bob"), teamId, et, {
      hosts: [{ userId: "cy", isFixed: false, weight: 100, priority: 2 }],
      roundRobinWindowDays: 30,
    });
    expect(await failure(bookAs("dee", et, SAT("21:00"), true))).toBe("NOT_FOUND"); // a member who is not a host
    expect(await failure(bookAs("eve", et, SAT("21:00"), true))).toBe("NOT_FOUND");
    expect(await failure(bookAs("cy", et, SAT("21:00"), true))).toBe("OK"); // a host
    expect(await failure(bookAs("bob", et, SAT("22:00"), true, "z@example.com"))).toBe("OK"); // the team's manager
    expect(await failure(bookAs("ada", et, SAT("23:00"), true, "y@example.com"))).toBe("OK"); // an admin outside the team
    // Having created a team event type grants nothing once the person no longer manages the team.
    await db.update(membership).set({ isManager: false }).where(eq(membership.userId, "bob"));
    expect(await failure(bookAs("bob", et, SAT("20:00"), true, "w@example.com"))).toBe("NOT_FOUND");
  });

  it("without an actor anyTime is refused", async () => {
    const target = (await apiBookingTarget(db, { id: "ada", role: "user" }, ids.intro))!;
    const input = { host: target.host, eventType: target.eventType, start: SAT("21:00"), durationMin: 30, booker: booker(), guests: [], now: NOW };
    expect(await failure(createBooking(db, { ...input, anyTime: { actor: who("") } }))).toBe("NOT_FOUND");
  });

  it("through the API, ada's key books outside hours with anyTime, and a non-host's key gets 404", async () => {
    const body = { eventTypeId: ids.intro, start: iso(SAT("21:00")), attendee: attendee() };
    const refused = await post(await apiAuth(db, "ada", ["bookings:create"]), body);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.code).toBe("slot_unavailable");
    const ok = await post(await apiAuth(db, "ada", ["bookings:create"]), { ...body, anyTime: true });
    expect(ok.status).toBe(201);
    const [row] = await db.select().from(booking).where(eq(booking.source, "api"));
    expect(row.startAt.getTime()).toBe(SAT("21:00"));
    const notHost = await post(await apiAuth(db, "bob", ["bookings:create"]), { ...body, start: iso(SAT("22:00")), anyTime: true });
    expect(notHost.status).toBe(404);
    expect(await db.select().from(booking)).toHaveLength(1);
  });

  it("hostCreateBooking books for the attendee outside hours when asked, and not otherwise", async () => {
    const input = { eventTypeId: ids.intro, start: SAT("21:00"), durationMin: 30, attendee: booker(), guests: [], responses: {} };
    expect(await hostCreateBooking(db, { id: "ada" }, { ...input, anyTime: false }, deps)).toMatchObject({ ok: false });
    expect(await hostCreateBooking(db, { id: "ada" }, { ...input, anyTime: true }, deps)).toMatchObject({ ok: true });
    expect(await hostCreateBooking(db, { id: "bob" }, { ...input, start: SAT("22:00"), anyTime: true }, deps)).toMatchObject({ ok: false });
    const [row] = await db.select().from(booking);
    expect(row.source).toBe("web");
  });
});
