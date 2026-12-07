import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookingHost } from "@/db/schema";
import { createBooking } from "@/features/bookings/server/service";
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

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("@/features/calendars/server/runtime", () => ({ cachedExternalBusyFor: () => async () => [] }));

const host = (userId: string) => ({ userId, isFixed: true, weight: 100, priority: 2 });
const window = { start: MON("00:00"), end: MON("23:59") };

let teamId: string;
let etId: string;

/** Collective "intro" with cy and dee; dee is busy at 09:00 through a second collective type. */
async function setup(selective: boolean, type: "collective" | "round_robin" = "collective") {
  teamId = await managedWorld(db);
  etId = await createTeamEventType(db, who("ada"), teamId, type, form());
  await setHosts(db, who("ada"), teamId, etId, {
    hosts: [host("cy"), host("dee")],
    roundRobinWindowDays: 30,
    allowSelectiveHosts: selective,
  });
  const solo = await createTeamEventType(db, who("ada"), teamId, "collective", form({ slug: "solo", title: "Solo" }));
  await setHosts(db, who("ada"), teamId, solo, { hosts: [host("dee")], roundRobinWindowDays: 30 });
  const t = await resolveBookingTarget(db, { team: "acme", slug: "solo" });
  await createBooking(db, { host: t!.host, hosts: t!.hosts, hostsLabel: t!.displayName, eventType: t!.eventType, start: MON("09:00"), durationMin: 30, booker: booker(9), guests: [], now: NOW });
  invalidatePublicContext();
}

async function ask(extra: Record<string, unknown>) {
  const { POST } = await import("@/app/api/public/slots/route");
  const res = await POST(new Request("http://localhost/api/public/slots", { method: "POST", body: JSON.stringify({ team: "acme", slug: "intro", duration: 30, ...window, ...extra }) }));
  return { status: res.status, starts: ((await res.json()) as { slots?: { start: number }[] }).slots?.map((s) => s.start) ?? [] };
}

async function book(hosts?: string[]) {
  const t = await resolveBookingTarget(db, { team: "acme", slug: "intro", hosts });
  if (!t) return null;
  const made = await createBooking(db, { host: t.host, hosts: t.hosts, hostsLabel: t.displayName, eventType: t.eventType, start: MON("09:00"), durationMin: 30, booker: booker(1), guests: [], now: NOW });
  const rows = await db.select({ userId: bookingHost.userId }).from(bookingHost).where(eq(bookingHost.bookingId, made.booking.id));
  return rows.map((r) => r.userId).sort();
}

beforeEach(() => {
  invalidatePublicContext();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => vi.useRealTimers());

describe("selective collective hosts (TEAM-018)", () => {
  it("with the flag on, offers slots where only the selected hosts are free and books exactly them", async () => {
    await setup(true);
    expect((await ask({})).starts).not.toContain(MON("09:00")); // dee is busy
    expect((await ask({ hosts: ["cy"] })).starts).toContain(MON("09:00"));
    expect(await book(["cy"])).toEqual(["cy"]);
  });

  it("with the flag off, ?hosts= gives the full host set for slots and booking", async () => {
    await setup(false);
    expect((await ask({ hosts: ["cy"] })).starts).not.toContain(MON("09:00"));
    const t = await resolveBookingTarget(db, { team: "acme", slug: "intro", hosts: ["cy"] });
    expect(t?.hosts?.map((h) => h.host.id)).toEqual(["cy", "dee"]);
  });

  it("gives null (404) for an unknown username", async () => {
    await setup(true);
    expect(await resolveBookingTarget(db, { team: "acme", slug: "intro", hosts: ["nobody"] })).toBeNull();
    expect((await ask({ hosts: ["nobody"] })).status).toBe(404);
  });

  it("ignores the parameter on round robin", async () => {
    await setup(true, "round_robin");
    const t = await resolveBookingTarget(db, { team: "acme", slug: "intro", hosts: ["nobody"] });
    expect(t?.hosts?.map((h) => h.host.id)).toEqual(["cy", "dee"]);
  });

  it("lets only a team admin turn the flag on", async () => {
    await setup(false);
    const input = { hosts: [host("cy"), host("dee")], roundRobinWindowDays: 30, allowSelectiveHosts: true };
    expect(await code(setHosts(db, who("cy"), teamId, etId, input))).toBe("FORBIDDEN");
    expect((await resolveBookingTarget(db, { team: "acme", slug: "intro" }))?.eventType.allowSelectiveHosts).toBe(false);
    expect(await code(setHosts(db, who("bob"), teamId, etId, input))).toBe("OK");
    expect((await resolveBookingTarget(db, { team: "acme", slug: "intro" }))?.eventType.allowSelectiveHosts).toBe(true);
  });
});
