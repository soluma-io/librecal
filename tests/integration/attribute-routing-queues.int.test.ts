import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, eventType, routingFormResponse } from "@/db/schema";
import { attributeInputSchema } from "@/features/attributes/schemas";
import { listAttributes, saveAttribute, setMemberAttributes } from "@/features/attributes/server/service";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { roundRobinStats } from "@/features/bookings/server/rr-counts";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { createForm, submitResponse, updateForm } from "@/features/routing-forms/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { booker, code, form, MON, NOW, managedWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

const { db, close } = testDatabase();
afterAll(close);

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/security/public-limits", async (orig) => ({
  ...(await orig<typeof import("@/lib/security/public-limits")>()),
  clientIp: () => "203.0.113.7",
  overLimit: async () => false,
  overAddressLimit: async () => false,
  overLocalLimit: () => false,
}));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", CAPTCHA: "none", JITSI_BASE_URL: "https://meet.jit.si", meetingServer: null }),
}));
vi.mock("@/lib/crypto/encryption", async (orig) => ({ ...(await orig<typeof import("@/lib/crypto/encryption")>()), cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }) }));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => "job" }));
vi.mock("@/features/calendars/server/runtime", () => ({ cachedExternalBusyFor: () => async () => [], externalBusyFor: () => async () => [] }));

const { createBookingAction } = await import("@/features/bookings/server/public-actions");

const deps = { enqueueDelivery: async () => {}, enqueueJob: async () => {}, enqueueWorkflow: async () => {} };
const host = (userId: string) => ({ userId, isFixed: false, weight: 100, priority: 2 });
const DAY = 86_400_000;

let teamId: string;
let etId: string;
let regionId: string;
let languageId: string;
let emea: string;
let apac: string;
let english: string;
let counter = 0;

const routingForm = (rules?: unknown[]) =>
  routingFormSchema.parse({
    name: "Sales",
    fields: [{ key: "region", label: "Region", type: "select", required: true, options: ["EMEA", "APAC", "LATAM"] }],
    rules: rules ?? [rule()],
    fallback: { kind: "message", message: "No route" },
  });
const byRegion = () => ({ match: "all", conditions: [{ attributeId: regionId, operator: "in", value: { kind: "field", fieldKey: "region" } }] });
const rule = (hostFilter: Record<string, unknown> = {}, id = "r1") => ({
  id,
  match: "all",
  conditions: [{ field: "region", operator: "in", value: ["EMEA", "APAC", "LATAM"] }],
  action: { kind: "event_type", eventTypeId: etId },
  hostFilter: { filter: byRegion(), weightAttributeId: regionId, ...hostFilter },
});

const attr = (name: string, type: "multi_select" | "text", options: string[] = []) =>
  saveAttribute(
    db,
    who("ada"),
    teamId,
    null,
    attributeInputSchema.parse({ name, slug: name.toLowerCase(), type, options: options.map((value) => ({ value })) }),
  );
const optionIds = async (id: string) =>
  new Map((await listAttributes(db, who("ada"), teamId)).find((a) => a.id === id)!.options.map((o) => [o.value, o.id]));
const has = (attributeId: string, optionId: string, weight: number | null = null) => [{ attributeId, optionId, value: null, weight }];

beforeEach(async () => {
  counter = 0;
  teamId = await managedWorld(db);
  etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "demo", title: "Demo" }));
  await setHosts(db, who("ada"), teamId, etId, {
    hosts: [host("bob"), host("cy"), host("dee")],
    roundRobinWindowDays: 30,
  });
  await db.update(eventType).set({ roundRobinWeightsEnabled: true }).where(eq(eventType.id, etId));
  regionId = await attr("Region", "multi_select", ["EMEA", "APAC", "LATAM"]);
  languageId = await attr("Language", "multi_select", ["English", "French"]);
  const regions = await optionIds(regionId);
  emea = regions.get("EMEA")!;
  apac = regions.get("APAC")!;
  english = (await optionIds(languageId)).get("English")!;
  invalidatePublicContext();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => vi.useRealTimers());

const submit = async (formId: string, region: string) => (await submitResponse(db, formId, { region }, deps)).responseId;
const responseRow = async (id: string) => (await db.select().from(routingFormResponse).where(eq(routingFormResponse.id, id)))[0];

async function book(routing: string | undefined, start: number) {
  const res = await createBookingAction({
    team: "acme",
    slug: "demo",
    start,
    duration: 30,
    booker: booker(++counter),
    idempotencyKey: crypto.randomUUID(),
    ...(routing && { routing }),
  });
  expect(res).toMatchObject({ ok: true });
  if (!res.ok) throw new Error(res.message);
  const [b] = await db.select({ organizerId: booking.organizerId }).from(booking).where(eq(booking.uid, res.data.uid));
  return b.organizerId;
}

/** Slot number `n`: Monday to Friday, eight half-hours a day. */
const slot = (n: number) => MON(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30"][n % 8]) + Math.floor(n / 8) * DAY;

describe("fallback hosts, attribute weights and virtual queues (RTE-007)", () => {
  it("routes to the fallback subset when no member matches, and books it", async () => {
    await setMemberAttributes(db, who("ada"), teamId, "bob", [...has(regionId, emea), ...has(languageId, english)]);
    await setMemberAttributes(db, who("ada"), teamId, "cy", has(regionId, apac));
    await setMemberAttributes(db, who("ada"), teamId, "dee", has(regionId, apac));
    const fallback = { match: "all", conditions: [{ attributeId: languageId, operator: "in", value: { kind: "options", optionIds: [english] } }] };
    const id = await createForm(db, who("ada"), teamId, routingForm([rule({ fallback, weightAttributeId: null })]));
    const responseId = await submit(id, "LATAM");
    const row = await responseRow(responseId);
    expect(row.routedHosts?.map((h) => h.userId)).toEqual(["bob"]);
    expect(row.usedHostFallback).toBe(true);
    expect(await book(responseId, slot(0))).toBe("bob");
    const direct = await responseRow(await submit(id, "EMEA"));
    expect(direct.usedHostFallback).toBe(false);
  });

  it("gives a host with a heavier attribute weight a larger share", async () => {
    await setMemberAttributes(db, who("ada"), teamId, "bob", has(regionId, emea, 100));
    await setMemberAttributes(db, who("ada"), teamId, "dee", has(regionId, emea, 300));
    const id = await createForm(db, who("ada"), teamId, routingForm());
    const wins = { bob: 0, dee: 0 } as Record<string, number>;
    for (let n = 0; n < 40; n++) wins[(await book(await submit(id, "EMEA"), slot(n)))!]++;
    expect(wins.bob + wins.dee).toBe(40);
    expect(wins.dee).toBeGreaterThanOrEqual(27);
    expect(wins.dee).toBeLessThanOrEqual(33);
  });

  it("counts only the route's own bookings in its queue", async () => {
    await setMemberAttributes(db, who("ada"), teamId, "bob", [...has(regionId, emea), ...has(regionId, apac)]);
    await setMemberAttributes(db, who("ada"), teamId, "cy", has(regionId, emea));
    await setMemberAttributes(db, who("ada"), teamId, "dee", has(regionId, emea));
    const id = await createForm(db, who("ada"), teamId, routingForm());
    for (let n = 0; n < 10; n++) expect(await book(await submit(id, "APAC"), slot(n))).toBe("bob");
    const et = (await db.select().from(eventType).where(eq(eventType.id, etId)))[0];
    const emeaKey = `${id}:r1:${emea}`;
    const count = async (queueKey?: string) => (await roundRobinStats(db, et, ["bob"], NOW, { queueKey })).candidates.get("bob")!.recentBookings;
    expect(await count()).toBe(10);
    expect(await count(emeaKey)).toBe(0);
    expect(await count(`${id}:r1:${apac}`)).toBe(10);
    const emeaResponse = await submit(id, "EMEA");
    expect((await responseRow(emeaResponse)).queueKey).toBe(emeaKey);
    expect(await book(emeaResponse, slot(20))).toBe("bob");
    expect(await count()).toBe(11);
    expect(await count(emeaKey)).toBe(1);
  });

  it("refuses a weight attribute that is not a select attribute", async () => {
    const text = await attr("Notes", "text");
    const id = await createForm(db, who("ada"), teamId, routingForm());
    expect(await code(updateForm(db, who("ada"), id, routingForm([rule({ weightAttributeId: text })])))).toBe(
      "INVALID_TARGET",
    );
    expect(await code(createForm(db, who("ada"), teamId, routingForm([rule({ weightAttributeId: text })])))).toBe(
      "INVALID_TARGET",
    );
  });

  it("keeps two forms with the same rule id in separate queues", async () => {
    for (const u of ["bob", "cy", "dee"]) await setMemberAttributes(db, who("ada"), teamId, u, has(regionId, emea));
    const a = await createForm(db, who("ada"), teamId, routingForm());
    const b = await createForm(db, who("ada"), teamId, routingForm());
    const [ra, rb] = [await responseRow(await submit(a, "EMEA")), await responseRow(await submit(b, "EMEA"))];
    expect(ra.queueKey).toBe(`${a}:r1:${emea}`);
    expect(rb.queueKey).toBe(`${b}:r1:${emea}`);
    expect(ra.queueKey).not.toBe(rb.queueKey);
  });

  it("offers only slots that book under a load threshold of one", async () => {
    for (const u of ["bob", "cy", "dee"]) await setMemberAttributes(db, who("ada"), teamId, u, has(regionId, emea));
    await db.update(eventType).set({ roundRobinMaxLead: 1 }).where(eq(eventType.id, etId));
    invalidatePublicContext();
    const id = await createForm(db, who("ada"), teamId, routingForm());
    const { POST } = await import("@/app/api/public/slots/route");
    for (let round = 0; round < 6; round++) {
      const routing = await submit(id, "EMEA");
      const res = await POST(new Request("http://localhost/api/public/slots", { method: "POST", body: JSON.stringify({ team: "acme", slug: "demo", duration: 30, start: MON("00:00"), end: MON("23:59"), routing }) }));
      const slots = ((await res.json()) as { slots: { start: number }[] }).slots;
      expect(slots.length).toBeGreaterThan(round);
      await book(routing, slots[round].start);
    }
  });
});
