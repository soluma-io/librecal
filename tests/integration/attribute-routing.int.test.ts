import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, routingFormResponse } from "@/db/schema";
import type { AttributeFilter } from "@/db/schema/attributes";
import { saveAttribute, listAttributes, setMemberAttributes } from "@/features/attributes/server/service";
import { attributeInputSchema } from "@/features/attributes/schemas";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { createBooking } from "@/features/bookings/server/service";
import { resolveBookingTarget } from "@/features/bookings/server/targets";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { createForm, submitResponse, updateForm } from "@/features/routing-forms/server/service";
import { createTeamEventType, setHosts } from "@/features/teams/server/event-types";
import { testDatabase } from "./helpers";
import { booker, code, form, MON, NOW, adminWorld } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them ("ada" is a server admin). */
const who = (id: string): TeamActor => ({ id, role: id === "ada" ? "admin" : "user" });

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
const window = { start: MON("00:00"), end: MON("23:59") };

let teamId: string;
let etId: string;
let regionId: string;
let emea: string;
let apac: string;

const byRegion: AttributeFilter = { match: "all", conditions: [{ attributeId: "", operator: "in", value: { kind: "field", fieldKey: "region" } }] };

const routingForm = (rules: unknown[] = [rule()]) =>
  routingFormSchema.parse({
    name: "Sales",
    fields: [{ key: "region", label: "Region", type: "select", required: true, options: ["EMEA", "APAC"] }],
    rules,
    fallback: { kind: "message", message: "No route" },
  });
const rule = (patch: Record<string, unknown> = {}) => ({
  id: "r1",
  match: "all",
  conditions: [{ field: "region", operator: "in", value: ["EMEA", "APAC"] }],
  action: { kind: "event_type", eventTypeId: etId },
  hostFilter: { filter: { ...byRegion, conditions: [{ ...byRegion.conditions[0], attributeId: regionId }] } },
  ...patch,
});

beforeEach(async () => {
  teamId = await adminWorld(db);
  etId = await createTeamEventType(db, who("ada"), teamId, "round_robin", form({ slug: "demo", title: "Demo" }));
  await setHosts(db, who("ada"), teamId, etId, {
    hosts: [host("bob"), host("cy"), host("dee")],
    roundRobinWindowDays: 30,
  });
  regionId = await saveAttribute(
    db,
    who("ada"),
    teamId,
    null,
    attributeInputSchema.parse({
      name: "Region",
      slug: "region",
      type: "multi_select",
      options: [{ value: "EMEA" }, { value: "APAC" }],
    }),
  );
  const options = (await listAttributes(db, who("ada"), teamId)).find((a) => a.id === regionId)!.options;
  emea = options.find((o) => o.value === "EMEA")!.id;
  apac = options.find((o) => o.value === "APAC")!.id;
  const has = (optionId: string) => [{ attributeId: regionId, optionId, value: null, weight: null }];
  await setMemberAttributes(db, who("ada"), teamId, "bob", has(emea));
  await setMemberAttributes(db, who("ada"), teamId, "cy", has(apac));
  await setMemberAttributes(db, who("ada"), teamId, "dee", has(apac));
  invalidatePublicContext();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => vi.useRealTimers());

async function submit(region: string, formId: string) {
  return (await submitResponse(db, formId, { region }, deps)).responseId;
}

async function bookRouted(routing: string | undefined, at: string, n: number) {
  const res = await createBookingAction({
    team: "acme",
    slug: "demo",
    start: MON(at),
    duration: 30,
    booker: booker(n),
    idempotencyKey: crypto.randomUUID(),
    ...(routing && { routing }),
  });
  expect(res).toMatchObject({ ok: true });
  if (!res.ok) throw new Error(res.message);
  const [b] = await db.select({ id: booking.id, organizerId: booking.organizerId }).from(booking).where(eq(booking.uid, res.data.uid));
  return b.organizerId;
}

async function slotsFor(extra: Record<string, unknown>) {
  const { POST } = await import("@/app/api/public/slots/route");
  const res = await POST(new Request("http://localhost/api/public/slots", { method: "POST", body: JSON.stringify({ team: "acme", slug: "demo", duration: 30, ...window, ...extra }) }));
  return ((await res.json()) as { slots?: { start: number }[] }).slots?.map((s) => s.start) ?? [];
}

describe("attribute routing (RTE-007)", () => {
  it("refuses a host filter on a personal form and one naming another team's attribute", async () => {
    expect(await code(createForm(db, who("ada"), null, routingForm()))).toBe("INVALID_TARGET");
    const other = await saveAttribute(
      db,
      who("ada"),
      await otherTeam(),
      null,
      attributeInputSchema.parse({ name: "Region", slug: "region", type: "text" }),
    );
    const foreign = rule({ hostFilter: { filter: { match: "all", conditions: [{ attributeId: other, operator: "equals", value: { kind: "text", value: "x" } }] } } });
    expect(await code(createForm(db, who("ada"), teamId, routingForm([foreign])))).toBe("INVALID_TARGET");
    const id = await createForm(db, who("ada"), teamId, routingForm());
    expect(await code(updateForm(db, who("ada"), id, routingForm([foreign])))).toBe("INVALID_TARGET");
    const collective = await createTeamEventType(
      db,
      who("ada"),
      teamId,
      "collective",
      form({ slug: "all", title: "All" }),
    );
    expect(
      await code(
        updateForm(
          db,
          who("ada"),
          id,
          routingForm([rule({ action: { kind: "event_type", eventTypeId: collective } })]),
        ),
      ),
    ).toBe("INVALID_TARGET");
  });

  it("stores the routed hosts at submit time", async () => {
    const id = await createForm(db, who("ada"), teamId, routingForm());
    const responseId = await submit("APAC", id);
    const [row] = await db.select().from(routingFormResponse).where(eq(routingFormResponse.id, responseId));
    expect(row.routedHosts?.map((h) => h.userId).sort()).toEqual(["cy", "dee"]);
  });

  it("books only cy or dee over ten bookings with their own submissions", async () => {
    const id = await createForm(db, who("ada"), teamId, routingForm());
    const hours = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30"];
    const organizers: string[] = [];
    for (const [i, at] of hours.entries()) organizers.push(await bookRouted(await submit("APAC", id), at, i + 1));
    expect(organizers.every((o) => o === "cy" || o === "dee")).toBe(true);
  });

  it("offers only the times when a routed host is free", async () => {
    const id = await createForm(db, who("ada"), teamId, routingForm());
    const responseId = await submit("APAC", id);
    // cy and dee take 10:00 with a booking of another event type; bob stays free.
    const other = await createTeamEventType(
      db,
      who("ada"),
      teamId,
      "collective",
      form({ slug: "solo", title: "Solo" }),
    );
    await setHosts(db, who("ada"), teamId, other, {
      hosts: [
        { userId: "cy", isFixed: true, weight: 100, priority: 2 },
        { userId: "dee", isFixed: true, weight: 100, priority: 2 },
      ],
      roundRobinWindowDays: 30,
    });
    invalidatePublicContext();
    const t = await resolveBookingTarget(db, { team: "acme", slug: "solo" });
    await createBooking(db, { host: t!.host, hosts: t!.hosts, hostsLabel: t!.displayName, eventType: t!.eventType, start: MON("10:00"), durationMin: 30, booker: booker(9), guests: [], now: NOW });
    invalidatePublicContext();
    expect(await slotsFor({})).toContain(MON("10:00"));
    expect(await slotsFor({ routing: responseId })).not.toContain(MON("10:00"));
  });

  it("no longer narrows once a booking carries the response", async () => {
    const id = await createForm(db, who("ada"), teamId, routingForm());
    const responseId = await submit("APAC", id);
    await bookRouted(responseId, "09:00", 1);
    const other = await createTeamEventType(
      db,
      who("ada"),
      teamId,
      "collective",
      form({ slug: "solo", title: "Solo" }),
    );
    await setHosts(db, who("ada"), teamId, other, {
      hosts: [
        { userId: "cy", isFixed: true, weight: 100, priority: 2 },
        { userId: "dee", isFixed: true, weight: 100, priority: 2 },
      ],
      roundRobinWindowDays: 30,
    });
    invalidatePublicContext();
    const t = await resolveBookingTarget(db, { team: "acme", slug: "solo" });
    await createBooking(db, { host: t!.host, hosts: t!.hosts, hostsLabel: t!.displayName, eventType: t!.eventType, start: MON("10:00"), durationMin: 30, booker: booker(9), guests: [], now: NOW });
    invalidatePublicContext();
    expect(await slotsFor({ routing: responseId })).toContain(MON("10:00"));
  });

  it("books exactly as today when the rule has no host filter", async () => {
    const id = await createForm(db, who("ada"), teamId, routingForm([rule({ hostFilter: undefined })]));
    const responseId = await submit("APAC", id);
    const [row] = await db.select().from(routingFormResponse).where(eq(routingFormResponse.id, responseId));
    expect(row.routedHosts).toBeNull();
    const organizer = await bookRouted(responseId, "09:00", 1);
    expect(["bob", "cy", "dee"]).toContain(organizer);
  });
});

async function otherTeam(): Promise<string> {
  const { createTeam } = await import("@/features/teams/server/service");
  return createTeam(db, "ada", { name: "Other", slug: "other", logoUrl: null, brandColor: null });
}
