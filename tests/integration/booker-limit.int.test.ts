import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, user } from "@/db/schema";
import { BookingFailure, cancelByAttendee, createBooking } from "@/features/bookings/server/service";
import { DEFAULT_EVENT_TYPE, eventTypeFormSchema } from "@/features/event-types/schemas";
import { createEventType, findPublicEventType, findPublicHost } from "@/features/event-types/server/service";
import { ensureDefaultSchedule } from "@/features/schedules/server/service";
import { resetDatabase, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const HOUR = 3_600_000;
const NOW = Date.parse("2026-10-01T08:00:00Z");
const MON_10 = Date.parse("2026-10-05T10:00:00Z");
const booker = (email = "b1@example.com") => ({ name: "Booker", email, timeZone: "UTC", locale: "en" });

async function setup(patch: Record<string, unknown> = {}) {
  await resetDatabase(db);
  await db.execute(sql`TRUNCATE "booking", "schedule", "event_type" CASCADE`);
  await db.insert(user).values({ id: "host1", name: "Ada", email: "ada@example.com", username: "ada", emailVerified: true, timeZone: "UTC" });
  await ensureDefaultSchedule(db, "host1", "UTC");
  await createEventType(
    db,
    "host1",
    eventTypeFormSchema.parse({ ...DEFAULT_EVENT_TYPE, title: "Intro", slug: "intro", minNoticeMinutes: 0, maxActiveBookingsPerBooker: 1, ...patch }),
  );
  const host = (await findPublicHost(db, "ada"))!;
  const eventType = (await findPublicEventType(db, host.id, "intro"))!;
  return { host, eventType, input: { host, eventType, start: MON_10, durationMin: 30, booker: booker(), guests: [] as string[], now: NOW } };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    if (e instanceof BookingFailure) return e.detail ? `${e.code}:${e.detail}` : e.code;
    throw e;
  }
};

describe("booker active-booking limit", () => {
  beforeEach(() => resetDatabase(db));

  it("refuses a second booking from the same email, case-insensitively, naming the existing booking", async () => {
    const { input } = await setup();
    const first = await createBooking(db, input);
    const second = { ...input, start: MON_10 + 2 * HOUR, booker: booker("B1@Example.com") };
    expect(await code(createBooking(db, second))).toBe(`BOOKER_LIMIT:${first.booking.uid}`);
    expect(await code(createBooking(db, { ...second, booker: booker("other@example.com") }))).toBe("OK");
  });

  it("allows a reschedule of the existing booking", async () => {
    const { input } = await setup();
    const first = await createBooking(db, input);
    const moved = await createBooking(db, { ...input, start: MON_10 + 2 * HOUR, reschedule: { uid: first.booking.uid, token: first.token } });
    expect(moved.booking.status).toBe("accepted");
  });

  it("does not count cancelled bookings", async () => {
    const { input } = await setup();
    const first = await createBooking(db, input);
    await cancelByAttendee(db, { uid: first.booking.uid, token: first.token, now: NOW });
    expect(await code(createBooking(db, { ...input, start: MON_10 + 2 * HOUR }))).toBe("OK");
  });

  it("does not count past bookings", async () => {
    const { input } = await setup();
    const first = await createBooking(db, input);
    await db.update(booking).set({ startAt: new Date(NOW - 48 * HOUR), endAt: new Date(NOW - 47 * HOUR) }).where(eq(booking.id, first.booking.id));
    expect(await code(createBooking(db, { ...input, start: MON_10 + 2 * HOUR }))).toBe("OK");
  });

  it("counts a seat join", async () => {
    const { input } = await setup({ seatsPerSlot: 3 });
    await createBooking(db, input);
    await createBooking(db, { ...input, booker: booker("b2@example.com") });
    expect(await code(createBooking(db, { ...input, start: MON_10 + 2 * HOUR, booker: booker("b2@example.com") }))).toMatch(/^BOOKER_LIMIT:/);
  });

  it("has no limit by default", async () => {
    const { input } = await setup({ maxActiveBookingsPerBooker: null });
    await createBooking(db, input);
    expect(await code(createBooking(db, { ...input, start: MON_10 + 2 * HOUR }))).toBe("OK");
  });

  it("validates the form range", () => {
    const parse = (n: number) => eventTypeFormSchema.safeParse({ ...DEFAULT_EVENT_TYPE, title: "x", slug: "x", maxActiveBookingsPerBooker: n }).success;
    expect([parse(0), parse(1), parse(100), parse(101)]).toEqual([false, true, true, false]);
  });
});
