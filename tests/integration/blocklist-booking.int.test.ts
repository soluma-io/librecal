import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attendee, auditEvent, blocklistEntry, booking, eventType } from "@/db/schema";
import { addGuests } from "@/features/bookings/server/edit";
import { hostCreateBooking } from "@/features/bookings/server/host-booking";
import { createBooking } from "@/features/bookings/server/service";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { resetApiRates } from "@/lib/api/auth";
import { clearAuditLog, testDatabase } from "./helpers";
import { apiAuth, type ApiAuth, booker, code, form, MON, NOW, world } from "./team-fixtures";

/** Every path that puts a person on a booking refuses one on the blocklist (ADM-015). */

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

const { createBookingAction, sendBookerCodeAction } = await import("@/features/bookings/server/public-actions");
const { POST: apiCreate } = await import("@/app/api/v1/bookings/route");
const { POST: apiGuests } = await import("@/app/api/v1/bookings/[uid]/guests/route");

const BLOCKED = "This email address can't be used to book here.";
const BLOCKED_GUEST = "A guest's email address can't be used to book here.";
const deps = { cipher: { encrypt: (s: string) => s, decrypt: (s: string) => s } as never, enqueue: (async () => "job") as never, now: NOW };

let eventTypeId = "";

beforeEach(async () => {
  await world(db);
  await clearAuditLog(db);
  resetApiRates();
  eventTypeId = await createEventType(db, "ada", form(), { defaultReminder: false });
  await db.insert(blocklistEntry).values([
    { id: "spam-domain", kind: "domain", value: "spam.example" },
    { id: "troll-email", kind: "email", value: "troll@example.org" },
  ]);
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => vi.useRealTimers());

async function service() {
  const host = (await findPublicHost(db, "ada"))!;
  const eventType = (await findPublicEventType(db, host.id, "intro"))!;
  return { host, eventType, start: MON("10:00"), durationMin: 30, booker: booker(), guests: [] as string[], now: NOW };
}

const blockedEvents = () => db.select().from(auditEvent).where(eq(auditEvent.action, "booking.blocked"));
const bookings = async () => db.$count(booking);

describe("createBooking (ADM-015)", () => {
  it("refuses a blocked booker, by domain and subdomain or by exact address, and books nothing", async () => {
    const input = await service();
    for (const email of ["a@spam.example", "a@mail.spam.example", "TROLL@example.org"]) {
      expect(await code(createBooking(db, { ...input, booker: { ...booker(), email } })), email).toBe("BLOCKED");
    }
    expect(await bookings()).toBe(0);
    expect(await code(createBooking(db, { ...input, booker: { ...booker(), email: "a@notspam.example" } }))).toBe("OK");
    expect(await code(createBooking(db, { ...input, start: MON("11:00"), booker: { ...booker(), email: "troll+x@example.org" } }))).toBe("OK");
  });

  it("refuses a blocked guest", async () => {
    const input = await service();
    expect(await code(createBooking(db, { ...input, guests: ["ok@example.com", "x@spam.example"] }))).toBe("BLOCKED");
    expect(await bookings()).toBe(0);
  });

  it("records booking.blocked without an actor and with the entry, once an hour per address", async () => {
    const input = await service();
    const attempt = () => code(createBooking(db, { ...input, booker: { ...booker(), email: "a@spam.example" } }));
    await attempt();
    await attempt();
    const events = await blockedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: null, targetType: "blocklist", targetId: "spam-domain", data: { email: "a@spam.example", role: "booker", eventTypeId } });
  });

  it("refuses a reschedule by the booker into a blocked address", async () => {
    const input = await service();
    const first = await createBooking(db, input);
    const moved = createBooking(db, { ...input, start: MON("11:00"), booker: { ...booker(), email: "troll@example.org" }, reschedule: { uid: first.booking.uid, token: first.token } });
    expect(await code(moved)).toBe("BLOCKED");
    const [row] = await db.select().from(booking).where(eq(booking.id, first.booking.id));
    expect(row.status).toBe("accepted");
  });
});

describe("the public booking page (ADM-015)", () => {
  const attempt = (email: string, guests: string[] = []) =>
    createBookingAction({ username: "ada", slug: "intro", start: MON("10:00"), duration: 30, booker: { ...booker(), email }, guests, idempotencyKey: crypto.randomUUID() });

  it("refuses a blocked booker or guest with a message that does not name the blocklist", async () => {
    expect(await attempt("a@spam.example")).toEqual({ ok: false, message: BLOCKED });
    expect(await attempt("a@ok.example", ["troll@example.org"])).toEqual({ ok: false, message: BLOCKED_GUEST });
    expect(await bookings()).toBe(0);
    expect((await blockedEvents()).map((e) => e.data.role).toSorted()).toEqual(["booker", "guest"]);
    expect((await attempt("a@ok.example")).ok).toBe(true);
  });

  it("sends no email code to a blocked address", async () => {
    await db.update(eventType).set({ requiresBookerEmailVerification: true }).where(eq(eventType.id, eventTypeId));
    expect(await sendBookerCodeAction({ username: "ada", slug: "intro", email: "a@spam.example" })).toEqual({ ok: false, message: BLOCKED });
  });
});

describe("hosts and the REST API (ADM-015)", () => {
  it("refuses a host booking for a blocked attendee, any time included", async () => {
    const base = { eventTypeId, start: MON("10:00"), durationMin: 30, attendee: { ...booker(), email: "a@spam.example" }, guests: [], responses: {}, anyTime: true };
    expect(await hostCreateBooking(db, { id: "ada" }, base, deps)).toEqual({ ok: false, message: BLOCKED });
    expect(await hostCreateBooking(db, { id: "ada" }, { ...base, attendee: booker(), guests: ["troll@example.org"] }, deps)).toEqual({ ok: false, message: BLOCKED_GUEST });
    expect(await bookings()).toBe(0);
  });

  function post(key: ApiAuth, email: string, guests: string[] = []) {
    return apiCreate(
      new Request("https://cal.test/api/v1/bookings", {
        method: "POST",
        headers: { ...key, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ eventTypeId, start: new Date(MON("10:00")).toISOString(), attendee: { name: "Grace", email, timeZone: "UTC" }, guests }),
      }),
    );
  }

  it("answers the API with validation_failed and the same wording", async () => {
    const key = await apiAuth(db, "ada", ["bookings:create"]);
    const res = await post(key, "a@spam.example");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatchObject({ code: "validation_failed", message: BLOCKED });
    const guest = await post(key, "a@ok.example", ["troll@example.org"]);
    expect((await guest.json()).error).toMatchObject({ code: "validation_failed", message: BLOCKED_GUEST });
    expect(await bookings()).toBe(0);
  });

  it("refuses adding a blocked guest to an existing booking, in the dashboard and the API", async () => {
    const made = await createBooking(db, await service());
    const add = (emails: string[]) => addGuests(db, { actorId: { id: "ada", role: "user" }, bookingId: made.booking.id, emails, now: NOW, onCommit: async () => {} });
    expect(await code(add(["ok@example.com", "x@spam.example"]))).toBe("BLOCKED");
    const res = await apiGuests(
      new Request(`https://cal.test/api/v1/bookings/${made.booking.uid}/guests`, {
        method: "POST",
        headers: { ...(await apiAuth(db, "ada", ["bookings:create"])), "content-type": "application/json" },
        body: JSON.stringify({ emails: ["troll@example.org"] }),
      }),
      { params: Promise.resolve({ uid: made.booking.uid }) } as never,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatchObject({ code: "validation_failed", message: BLOCKED_GUEST });
    expect((await db.select().from(attendee).where(eq(attendee.bookingId, made.booking.id))).map((a) => a.email)).toEqual(["b1@example.com"]);
    expect(await code(add(["ok@example.com"]))).toBe("OK");
  });
});
