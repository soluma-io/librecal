import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attendee, booking, eventType } from "@/db/schema";
import { createBooking, findBookingById } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createEventType } from "@/features/event-types/server/service";
import { createTeamEventType, setManaged } from "@/features/teams/server/event-types";
import { templateContext } from "@/features/workflows/steps/context";
import { renderTemplate } from "@/features/workflows/render";
import { booker, code, form, MON, NOW, managedWorld } from "./team-fixtures";
import { testDatabase } from "./helpers";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/security/public-limits", async (orig) => ({ ...(await orig<typeof import("@/lib/security/public-limits")>()), clientIp: () => "203.0.113.9" }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));
vi.mock("@/lib/crypto/encryption", async (orig) => ({ ...(await orig<typeof import("@/lib/crypto/encryption")>()), cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }) }));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => "job" }));

const { createBookingAction } = await import("@/features/bookings/server/public-actions");

const HOUR = 3_600_000;
const ref = { username: "ada", slug: "intro" };

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => vi.useRealTimers());

const question = (key: string, type: string, extra: Record<string, unknown> = {}) => ({ key, type, label: key, placeholder: null, required: false, hidden: false, options: [], condition: null, ...extra });

async function setup(patch: Record<string, unknown> = {}) {
  await managedWorld(db);
  return createEventType(db, "ada", form(patch), { defaultReminder: false });
}

const attempt = (extra: Record<string, unknown> = {}, bookerExtra: Record<string, unknown> = {}) =>
  createBookingAction({ ...ref, start: MON("10:00"), duration: 30, booker: { ...booker(), ...bookerExtra }, idempotencyKey: crypto.randomUUID(), ...extra });

describe("reschedule cutoff (EVT-009)", () => {
  async function rescheduleAt(patch: Record<string, unknown>) {
    await setup({ cancelCutoffMinutes: 24 * 60, ...patch });
    const { host, eventType: et } = (await resolveBookingTarget(db, ref))!;
    // The booking starts 3 hours after NOW.
    const start = NOW + 3 * HOUR;
    const first = await createBooking(db, { host, eventType: et, start, durationMin: 30, booker: booker(), guests: [], now: NOW - 48 * HOUR });
    return code(
      createBooking(db, { host, eventType: et, start: start + 24 * HOUR, durationMin: 30, booker: booker(), guests: [], now: NOW, reschedule: { uid: first.booking.uid, token: first.token } }),
    );
  }

  it("a shorter reschedule cutoff lets the attendee move a booking inside the cancel cutoff", async () => {
    expect(await rescheduleAt({ rescheduleCutoffMinutes: 120 })).toBe("OK");
  });

  it("with only the cancel cutoff the same reschedule is refused", async () => {
    expect(await rescheduleAt({})).toBe("NOT_ALLOWED");
  });
});

describe("split name (EVT-009)", () => {
  it("refuses a booking without a last name", async () => {
    await setup({ splitName: true });
    const result = await attempt({}, { firstName: "Ann" });
    expect(result).toMatchObject({ ok: false, fieldErrors: { "booker.lastName": expect.any(String) } });
  });

  it("stores both names, and a workflow variable renders the stored last name", async () => {
    await setup({ splitName: true });
    const result = await attempt({}, { firstName: "Ann Marie", lastName: "Lee" });
    expect(result.ok).toBe(true);
    const [row] = await db.select().from(booking);
    const [seat] = await db.select().from(attendee).where(eq(attendee.bookingId, row.id));
    expect(seat).toMatchObject({ name: "Ann Marie Lee", firstName: "Ann Marie", lastName: "Lee" });
    const details = (await findBookingById(db, row.id))!;
    const ctx = templateContext({ kind: "booking", details } as Parameters<typeof templateContext>[0], "https://cal.test");
    expect(renderTemplate("{attendee_last_name}", ctx, { locale: "en", timeZone: "UTC", hour12: false })).toBe("Lee");
  });

  it("without the setting the name field alone is enough", async () => {
    await setup({});
    expect((await attempt()).ok).toBe(true);
  });
});

describe("address and multi-email answers (EVT-009)", () => {
  it("round-trip into booking.responses", async () => {
    await setup({ questions: [question("where", "address", { required: true }), question("cc", "multi_email")] });
    const result = await attempt({ responses: { where: "1 Main St, Springfield", cc: ["A@x.io", "a@x.io", "b@x.io"] } });
    expect(result.ok).toBe(true);
    const [row] = await db.select().from(booking);
    expect(row.responses).toEqual({ where: "1 Main St, Springfield", cc: ["a@x.io", "b@x.io"] });
  });
});

describe("managed templates (EVT-023)", () => {
  it("locking policies pushes hideOrganizerEmail and the reschedule cutoff to the copies", async () => {
    const teamId = await managedWorld(db);
    const id = await createTeamEventType(
      db,
      who("ada"),
      teamId,
      "managed",
      form({ slug: "demo", hideOrganizerEmail: true, rescheduleCutoffMinutes: 90 }),
    );
    await setManaged(db, who("ada"), teamId, id, { lockedFields: ["policies"], assignees: ["cy"], now: NOW });
    const [copy] = await db.select().from(eventType).where(eq(eventType.parentId, id));
    expect(copy).toMatchObject({ hideOrganizerEmail: true, rescheduleCutoffMinutes: 90 });
  });

  it("locking questions pushes splitName", async () => {
    const teamId = await managedWorld(db);
    const id = await createTeamEventType(db, who("ada"), teamId, "managed", form({ slug: "demo", splitName: true }));
    await setManaged(db, who("ada"), teamId, id, { lockedFields: ["questions"], assignees: ["cy"], now: NOW });
    const [copy] = await db.select().from(eventType).where(eq(eventType.parentId, id));
    expect(copy.splitName).toBe(true);
  });
});
