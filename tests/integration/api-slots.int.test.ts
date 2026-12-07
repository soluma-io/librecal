import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { slotReservation } from "@/db/schema";
import { getAvailableSlots } from "@/features/bookings/server/service";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, type ApiAuth, form, manager, MON, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

/** Slots and slot reservations through the REST API (API-009). */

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

const { GET: listSlots } = await import("@/app/api/v1/slots/route");
const { POST: reserve } = await import("@/app/api/v1/slots/reservations/route");
const { DELETE: release } = await import("@/app/api/v1/slots/reservations/[uid]/route");
const { POST: book } = await import("@/app/api/v1/bookings/route");
const { GET: publicSlots } = await import("@/app/api/public/slots/route");


const iso = (hhmm: string, day = 5) => new Date(Date.parse(`2026-10-${String(day).padStart(2, "0")}T${hhmm}:00Z`)).toISOString();
const auth = (key: ApiAuth, extra: Record<string, string> = {}) => ({ ...key, "content-type": "application/json", ...extra });

function get(key: ApiAuth, params: Record<string, string>) {
  return listSlots(new Request(`https://cal.test/api/v1/slots?${new URLSearchParams(params)}`, { headers: auth(key) }));
}
const monday = (id: string, extra: Record<string, string> = {}) => ({ eventTypeId: id, start: iso("00:00"), end: iso("00:00", 6), ...extra });

function postReserve(key: ApiAuth, body: unknown) {
  return reserve(new Request("https://cal.test/api/v1/slots/reservations", { method: "POST", headers: auth(key), body: JSON.stringify(body) }));
}
function del(key: ApiAuth, uid: string) {
  return release(new Request(`https://cal.test/api/v1/slots/reservations/${uid}`, { method: "DELETE", headers: auth(key) }), { params: Promise.resolve({ uid }) } as never);
}
let counter = 0;
function postBook(key: ApiAuth, body: unknown) {
  return book(new Request("https://cal.test/api/v1/bookings", { method: "POST", headers: auth(key, { "idempotency-key": `k${++counter}` }), body: JSON.stringify(body) }));
}
const attendee = { name: "Grace", email: "grace@example.com", timeZone: "UTC" };

const ids: Record<string, string> = {};
let teamId: string;

async function teamType(slug: string, hostId: string) {
  const et = await createTeamEventType(db, who("bob"), teamId, "round_robin", form({ slug, title: slug }));
  await setHosts(db, who("bob"), teamId, et, {
    hosts: [{ userId: hostId, isFixed: false, weight: 100, priority: 2 }],
    roundRobinWindowDays: 30,
  });
  ids[slug] = et;
  return et;
}

async function setup() {
  teamId = await world(db);
  // bob manages the team; cy and dee are members; ada and eve are not in it.
  await manager(db, teamId, "bob");
  resetApiRates();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  ids.intro = await createEventType(db, "ada", form(), { defaultReminder: false });
}

describe("GET /api/v1/slots (API-009)", () => {
  beforeEach(setup);
  afterEach(() => vi.useRealTimers());

  it("lists the same slots as the engine for the same window", async () => {
    const res = await get(await apiAuth(db, "ada", ["slots:read", "bookings:create"]), monday(ids.intro));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    const host = (await findPublicHost(db, "ada"))!;
    const eventType = (await findPublicEventType(db, host.id, "intro"))!;
    const expected = await getAvailableSlots(db, { host, eventType, durationMin: eventType.durationMinutes, window: { start: MON("00:00"), end: MON("00:00") + 86_400_000 }, now: NOW });
    expect(expected.length).toBeGreaterThan(0);
    expect(data.slots).toEqual(expected.map((s) => ({ start: new Date(s.start).toISOString(), end: new Date(s.end).toISOString() })));
    expect(data.excluded).toBeUndefined();
  });

  it("refuses a window over 45 days, and a key without slots:read", async () => {
    const key = await apiAuth(db, "ada", ["slots:read", "bookings:create"]);
    const long = await get(key, { eventTypeId: ids.intro, start: iso("00:00"), end: "2026-11-20T00:00:00Z" });
    expect(long.status).toBe(400);
    expect((await long.json()).error.code).toBe("validation_failed");
    expect((await get(await apiAuth(db, "ada", ["bookings:create"]), monday(ids.intro))).status).toBe(403);
  });

  it("explains excluded times to the owner, with no ref, and to nobody else", async () => {
    const key = await apiAuth(db, "ada", ["slots:read", "bookings:create"]);
    expect((await postBook(key, { eventTypeId: ids.intro, start: iso("09:00"), attendee })).status).toBe(201);
    const { data } = await (await get(key, monday(ids.intro, { explain: "true" }))).json();
    expect(data.excluded).toContainEqual({ start: iso("07:00"), reason: "outside_working_hours" });
    expect(data.excluded).toContainEqual({ start: iso("09:00"), reason: "booking_conflict" });
    expect(JSON.stringify(data.excluded)).not.toContain("ref");
    expect(data.slots.map((s: { start: string }) => s.start)).not.toContain(iso("09:00"));
    expect((await get(await apiAuth(db, "bob", ["slots:read", "bookings:create"]), monday(ids.intro, { explain: "true" }))).status).toBe(404);
  });

  it("team types: a member host may list slots but not ask for reasons, the team's manager may", async () => {
    await teamType("demo", "cy");
    const cy = await apiAuth(db, "cy", ["slots:read", "bookings:create"]);
    expect((await get(cy, monday(ids.demo))).status).toBe(200);
    expect((await get(cy, monday(ids.demo, { explain: "true" }))).status).toBe(403);
    const res = await get(await apiAuth(db, "bob", ["slots:read", "bookings:create"]), monday(ids.demo, { explain: "true" }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.excluded).toContainEqual({ start: iso("07:00"), reason: "outside_working_hours" });
    // An admin outside the team runs it when signed in, but an app acting for them does not.
    await adminActor(db, "eve");
    expect((await get(await apiAuth(db, "eve", ["slots:read", "bookings:create"]), monday(ids.demo))).status).toBe(404);
  });
});

describe("/api/v1/slots/reservations (API-009)", () => {
  beforeEach(setup);
  afterEach(() => vi.useRealTimers());

  const starts = async (res: Response) => (await res.json()).data.slots.map((s: { start: string }) => s.start);

  it("a reservation hides the slot from the API and the public list, and books with its uid", async () => {
    const key = await apiAuth(db, "ada", ["slots:read", "bookings:create"]);
    const res = await postReserve(key, { eventTypeId: ids.intro, start: iso("09:00") });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.reservationUid.length).toBeGreaterThanOrEqual(43);
    expect(data.expiresAt).toBe(new Date(NOW + 5 * 60_000).toISOString());

    expect(await starts(await get(key, monday(ids.intro)))).not.toContain(iso("09:00"));
    const query = new URLSearchParams({ username: "ada", slug: "intro", duration: "30", start: String(MON("00:00")), end: String(MON("00:00") + 86_400_000) });
    const pub = await publicSlots(new Request(`https://cal.test/api/public/slots?${query}`));
    expect(((await pub.json()).slots as { start: number }[]).map((s) => s.start)).not.toContain(MON("09:00"));

    const other = await apiAuth(db, "ada", ["slots:read", "bookings:create"]);
    const taken = await postBook(other, { eventTypeId: ids.intro, start: iso("09:00"), attendee });
    expect(taken.status).toBe(409);
    expect((await taken.json()).error.code).toBe("slot_unavailable");
    expect((await postBook(key, { eventTypeId: ids.intro, start: iso("09:00"), attendee, reservationUid: data.reservationUid })).status).toBe(201);
  });

  it("DELETE frees the slot, a second DELETE is 404, and another user's key can't release it", async () => {
    const key = await apiAuth(db, "ada", ["slots:read", "bookings:create"]);
    const { data } = await (await postReserve(key, { eventTypeId: ids.intro, start: iso("09:00") })).json();
    expect((await del(await apiAuth(db, "bob", ["slots:read", "bookings:create"]), data.reservationUid)).status).toBe(404);
    expect(await db.select().from(slotReservation)).toHaveLength(1);
    const res = await del(key, data.reservationUid);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toBeNull();
    expect(await starts(await get(key, monday(ids.intro)))).toContain(iso("09:00"));
    expect((await del(key, data.reservationUid)).status).toBe(404);
  });

  it("refuses a team event type, a foreign one, an unoffered time and a key that can't book", async () => {
    await teamType("demo", "cy");
    const team = await postReserve(await apiAuth(db, "cy", ["slots:read", "bookings:create"]), { eventTypeId: ids.demo, start: iso("09:00") });
    expect(team.status).toBe(400);
    expect((await team.json()).error.message).toBe("Team event types can't be reserved");
    expect((await postReserve(await apiAuth(db, "bob", ["slots:read", "bookings:create"]), { eventTypeId: ids.intro, start: iso("09:00") })).status).toBe(404);
    expect((await postReserve(await apiAuth(db, "ada", ["bookings:write", "slots:read"]), { eventTypeId: ids.intro, start: iso("09:00") })).status).toBe(403);
    expect((await del(await apiAuth(db, "ada", ["bookings:write"]), "x".repeat(43))).status).toBe(403);
    const off = await postReserve(await apiAuth(db, "ada", ["slots:read", "bookings:create"]), { eventTypeId: ids.intro, start: iso("07:00") });
    expect(off.status).toBe(409);
    expect((await off.json()).error.code).toBe("slot_unavailable");
    expect(await db.select().from(slotReservation).where(eq(slotReservation.userId, "ada"))).toHaveLength(0);
  });
});
