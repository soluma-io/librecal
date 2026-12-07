import { afterEach, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { stickyHosts } from "@/features/bookings/sticky";
import { createBooking, getTeamSlots } from "@/features/bookings/server/service";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { booker, code, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

// The slots route reads the shared database handle; it is pointed at the test database.
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));

// No calendars are connected here; skip the runtime that would need the full environment.
vi.mock("@/features/calendars/server/runtime", () => ({ cachedExternalBusyFor: () => async () => [] }));

const cyHost = { userId: "cy", isFixed: false, weight: 100, priority: 4 };
const deeHost = { userId: "dee", isFixed: false, weight: 100, priority: 2 };

let teamId: string;
let etId: string;

async function target() {
  const t = await resolveBookingTarget(db, { team: "acme", slug: "intro" });
  if (!t) throw new Error("no target");
  return t;
}

async function book(start: number, n: number, reschedule?: { uid: string; token: string }) {
  const t = await target();
  return createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start, durationMin: 30, booker: booker(n), guests: [], now: NOW, reschedule });
}

const window = { start: MON("00:00"), end: MON("23:59") };

/**
 * Three bookings land on cy while only cy is a host (09:00, 10:00, 11:00), then dee joins the pool.
 * Fresh assignment now prefers dee (load 0 against 2), although cy has the higher priority.
 */
async function setup(sameHost: boolean) {
  teamId = await managedWorld(db);
  etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form());
  await setHosts(db, who("ada"), teamId, etId, { hosts: [cyHost], roundRobinWindowDays: 30 });
  const first = await book(MON("09:00"), 1);
  await book(MON("10:00"), 2);
  const third = await book(MON("11:00"), 3);
  await setHosts(db, who("ada"), teamId, etId, {
    hosts: [cyHost, deeHost],
    roundRobinWindowDays: 30,
    rescheduleWithSameHost: sameHost,
  });
  invalidatePublicContext();
  return { first, third };
}

beforeEach(() => invalidatePublicContext());
afterEach(() => vi.useRealTimers());

describe("same host on reschedule (TEAM-012)", () => {
  it("keeps the organizer when the switch is on, even though another host is less loaded", async () => {
    const { third } = await setup(true);
    const moved = await book(MON("14:00"), 3, { uid: third.booking.uid, token: third.token });
    expect(third.booking.organizerId).toBe("cy");
    expect(moved.booking.organizerId).toBe("cy");
  });

  it("refuses the new time when the organizer is busy then, although another host is free", async () => {
    const { third } = await setup(true);
    await expect(book(MON("09:00"), 3, { uid: third.booking.uid, token: third.token })).rejects.toMatchObject({ code: "SLOT_UNAVAILABLE" });
  });

  it("falls back to the whole pool when the organizer is no longer a host", async () => {
    const { third } = await setup(true);
    await setHosts(db, who("ada"), teamId, etId, {
      hosts: [deeHost],
      roundRobinWindowDays: 30,
      rescheduleWithSameHost: true,
    });
    const moved = await book(MON("14:00"), 3, { uid: third.booking.uid, token: third.token });
    expect(moved.booking.organizerId).toBe("dee");
  });

  it("re-runs the selection when the switch is off", async () => {
    const { third } = await setup(false);
    const moved = await book(MON("14:00"), 3, { uid: third.booking.uid, token: third.token });
    expect(moved.booking.organizerId).toBe("dee");
  });

  it("offers no slot where the current organizer is busy", async () => {
    const { third } = await setup(true);
    const t = await target();
    const base = { eventType: t.eventType, durationMin: 30, window, now: NOW };
    const all = await getTeamSlots(db, { ...base, hosts: t.hosts! });
    const sticky = await getTeamSlots(db, { ...base, hosts: stickyHosts(t.hosts!, third.booking.organizerId) });
    expect(all.some((s) => s.start === MON("09:00"))).toBe(true); // dee is free
    expect(sticky.some((s) => s.start === MON("09:00"))).toBe(false); // cy is busy
  });

  it("applies the same rule in the slots route, only for a reschedule", async () => {
    const { third } = await setup(true);
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const { POST } = await import("@/app/api/public/slots/route");
    const ask = async (extra: Record<string, unknown>) => {
      const res = await POST(new Request("http://localhost/api/public/slots", { method: "POST", body: JSON.stringify({ team: "acme", slug: "intro", duration: 30, ...window, ...extra }) }));
      return ((await res.json()) as { slots: { start: number }[] }).slots.map((s) => s.start);
    };
    expect(await ask({})).toContain(MON("09:00"));
    expect(await ask({ reschedule: third.booking.uid, token: third.token })).not.toContain(MON("09:00"));
  });

  it("lets only a team admin set the flag", async () => {
    await setup(false);
    const input = { hosts: [cyHost, deeHost], roundRobinWindowDays: 30, rescheduleWithSameHost: true };
    expect(await code(setHosts(db, who("cy"), teamId, etId, input))).toBe("FORBIDDEN");
    expect(await code(setHosts(db, who("bob"), teamId, etId, input))).toBe("OK");
    expect((await target()).eventType.rescheduleWithSameHost).toBe(true);
  });
});
