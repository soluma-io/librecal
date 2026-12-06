import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { slotReservation } from "@/db/schema";
import { answerConnect, pollConnect, startConnect } from "@/features/api/server/connect";
import { getAvailableSlots } from "@/features/bookings/server/service";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { listMyTeams } from "@/features/teams/server/service";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { form, MON, NOW, world } from "./team-fixtures";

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

async function keyFor(userId: string, scopes: string[] = ["slots:read", "bookings:create"]) {
  const flow = await startConnect(db, { appName: "Test app", scopes, now: NOW });
  expect(await answerConnect(db, { loginToken: flow.loginToken, userId, allow: true, now: NOW })).toBe(true);
  const polled = await pollConnect(db, { pollToken: flow.pollToken, now: NOW });
  if (polled.state !== "approved") throw new Error(polled.state);
  return polled.key;
}

const iso = (hhmm: string, day = 5) => new Date(Date.parse(`2026-10-${String(day).padStart(2, "0")}T${hhmm}:00Z`)).toISOString();
const auth = (key: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${key}`, "content-type": "application/json", ...extra });

function get(key: string, params: Record<string, string>) {
  return listSlots(new Request(`https://cal.test/api/v1/slots?${new URLSearchParams(params)}`, { headers: auth(key) }));
}
const monday = (id: string, extra: Record<string, string> = {}) => ({ eventTypeId: id, start: iso("00:00"), end: iso("00:00", 6), ...extra });

function postReserve(key: string, body: unknown) {
  return reserve(new Request("https://cal.test/api/v1/slots/reservations", { method: "POST", headers: auth(key), body: JSON.stringify(body) }));
}
function del(key: string, uid: string) {
  return release(new Request(`https://cal.test/api/v1/slots/reservations/${uid}`, { method: "DELETE", headers: auth(key) }), { params: Promise.resolve({ uid }) } as never);
}
let counter = 0;
function postBook(key: string, body: unknown) {
  return book(new Request("https://cal.test/api/v1/bookings", { method: "POST", headers: auth(key, { "idempotency-key": `k${++counter}` }), body: JSON.stringify(body) }));
}
const attendee = { name: "Grace", email: "grace@example.com", timeZone: "UTC" };

const ids: Record<string, string> = {};
let teamId: string;

async function teamType(slug: string, hostId: string) {
  const et = await createTeamEventType(db, "ada", teamId, "round_robin", form({ slug, title: slug }));
  await setHosts(db, "ada", teamId, et, { hosts: [{ userId: hostId, isFixed: false, weight: 100, priority: 2 }], roundRobinWindowDays: 30 });
  ids[slug] = et;
  return et;
}

async function setup() {
  await world(db);
  teamId = (await listMyTeams(db, "ada"))[0].id;
  resetApiRates();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  ids.intro = await createEventType(db, "ada", form(), { defaultReminder: false });
}

describe("GET /api/v1/slots (API-009)", () => {
  beforeEach(setup);
  afterEach(() => vi.useRealTimers());

  it("lists the same slots as the engine for the same window", async () => {
    const res = await get(await keyFor("ada"), monday(ids.intro));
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
    const key = await keyFor("ada");
    const long = await get(key, { eventTypeId: ids.intro, start: iso("00:00"), end: "2026-11-20T00:00:00Z" });
    expect(long.status).toBe(400);
    expect((await long.json()).error.code).toBe("validation_failed");
    expect((await get(await keyFor("ada", ["bookings:create"]), monday(ids.intro))).status).toBe(403);
  });

  it("explains excluded times to the owner, with no ref, and to nobody else", async () => {
    const key = await keyFor("ada");
    expect((await postBook(key, { eventTypeId: ids.intro, start: iso("09:00"), attendee })).status).toBe(201);
    const { data } = await (await get(key, monday(ids.intro, { explain: "true" }))).json();
    expect(data.excluded).toContainEqual({ start: iso("07:00"), reason: "outside_working_hours" });
    expect(data.excluded).toContainEqual({ start: iso("09:00"), reason: "booking_conflict" });
    expect(JSON.stringify(data.excluded)).not.toContain("ref");
    expect(data.slots.map((s: { start: string }) => s.start)).not.toContain(iso("09:00"));
    expect((await get(await keyFor("bob"), monday(ids.intro, { explain: "true" }))).status).toBe(404);
  });

  it("team types: a member host may list slots but not ask for reasons, an admin may", async () => {
    await teamType("demo", "cy");
    const cy = await keyFor("cy");
    expect((await get(cy, monday(ids.demo))).status).toBe(200);
    expect((await get(cy, monday(ids.demo, { explain: "true" }))).status).toBe(403);
    const res = await get(await keyFor("bob"), monday(ids.demo, { explain: "true" }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.excluded).toContainEqual({ start: iso("07:00"), reason: "outside_working_hours" });
  });
});

describe("/api/v1/slots/reservations (API-009)", () => {
  beforeEach(setup);
  afterEach(() => vi.useRealTimers());

  const starts = async (res: Response) => (await res.json()).data.slots.map((s: { start: string }) => s.start);

  it("a reservation hides the slot from the API and the public list, and books with its uid", async () => {
    const key = await keyFor("ada");
    const res = await postReserve(key, { eventTypeId: ids.intro, start: iso("09:00") });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.reservationUid.length).toBeGreaterThanOrEqual(43);
    expect(data.expiresAt).toBe(new Date(NOW + 5 * 60_000).toISOString());

    expect(await starts(await get(key, monday(ids.intro)))).not.toContain(iso("09:00"));
    const query = new URLSearchParams({ username: "ada", slug: "intro", duration: "30", start: String(MON("00:00")), end: String(MON("00:00") + 86_400_000) });
    const pub = await publicSlots(new Request(`https://cal.test/api/public/slots?${query}`));
    expect(((await pub.json()).slots as { start: number }[]).map((s) => s.start)).not.toContain(MON("09:00"));

    const other = await keyFor("ada");
    const taken = await postBook(other, { eventTypeId: ids.intro, start: iso("09:00"), attendee });
    expect(taken.status).toBe(409);
    expect((await taken.json()).error.code).toBe("slot_unavailable");
    expect((await postBook(key, { eventTypeId: ids.intro, start: iso("09:00"), attendee, reservationUid: data.reservationUid })).status).toBe(201);
  });

  it("DELETE frees the slot, a second DELETE is 404, and another user's key can't release it", async () => {
    const key = await keyFor("ada");
    const { data } = await (await postReserve(key, { eventTypeId: ids.intro, start: iso("09:00") })).json();
    expect((await del(await keyFor("bob"), data.reservationUid)).status).toBe(404);
    expect(await db.select().from(slotReservation)).toHaveLength(1);
    const res = await del(key, data.reservationUid);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toBeNull();
    expect(await starts(await get(key, monday(ids.intro)))).toContain(iso("09:00"));
    expect((await del(key, data.reservationUid)).status).toBe(404);
  });

  it("refuses a team event type, a foreign one, an unoffered time and a key that can't book", async () => {
    await teamType("demo", "cy");
    const team = await postReserve(await keyFor("cy"), { eventTypeId: ids.demo, start: iso("09:00") });
    expect(team.status).toBe(400);
    expect((await team.json()).error.message).toBe("Team event types can't be reserved");
    expect((await postReserve(await keyFor("bob"), { eventTypeId: ids.intro, start: iso("09:00") })).status).toBe(404);
    expect((await postReserve(await keyFor("ada", ["bookings:write", "slots:read"]), { eventTypeId: ids.intro, start: iso("09:00") })).status).toBe(403);
    expect((await del(await keyFor("ada", ["bookings:write"]), "x".repeat(43))).status).toBe(403);
    const off = await postReserve(await keyFor("ada"), { eventTypeId: ids.intro, start: iso("07:00") });
    expect(off.status).toBe(409);
    expect((await off.json()).error.code).toBe("slot_unavailable");
    expect(await db.select().from(slotReservation).where(eq(slotReservation.userId, "ada"))).toHaveLength(0);
  });
});
