import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking } from "@/db/schema";
import { createEventType } from "@/features/event-types/server/service";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { createForm as createRoutingForm, submitResponse } from "@/features/routing-forms/server/service";
import { workflowInputSchema } from "@/features/workflows/schemas";
import { createWorkflow } from "@/features/workflows/server/service";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { adminActor, apiAuth, manager, type ApiAuth, form, NOW, world } from "./team-fixtures";
import type { TeamActor } from "@/features/teams/server/access";

/** The person acting, as a signed-in session would carry them. */
const who = (id: string): TeamActor => ({ id, role: "user" });

/** Routing forms and workflows through the REST API (API-009); webhooks are not in it. */

const { db, close } = testDatabase();
afterAll(close);

const cipher = { encrypt: (s: string) => s, decrypt: (s: string) => s };

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ APP_URL: "https://cal.test", AUTH_SECRET: "test-secret-test-secret-test-secret-00", WEBHOOK_ALLOW_PRIVATE: true, meetingServer: null }),
}));
vi.mock("@/lib/crypto/encryption", async (orig) => ({ ...(await orig<typeof import("@/lib/crypto/encryption")>()), cipherFromEnv: () => ({ encrypt: (s: string) => s, decrypt: (s: string) => s }) }));
vi.mock("@/lib/jobs/enqueue", () => ({ enqueue: async () => "job" }));

const formsRoute = await import("@/app/api/v1/routing-forms/route");
const formRoute = await import("@/app/api/v1/routing-forms/[id]/route");
const responsesRoute = await import("@/app/api/v1/routing-forms/[id]/responses/route");
const workflowsRoute = await import("@/app/api/v1/workflows/route");

const ALL = ["routing_forms:read", "workflows:read"];

const BASE = "https://cal.test/api/v1";
const headers = (key: ApiAuth) => ({ ...key, "content-type": "application/json" });
const send = (key: ApiAuth, method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, headers: headers(key), body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;
// The envelope's data is whatever each route returns; the tests assert on its shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Envelope = { data: any; error: { code: string; message: string } | null; meta: { nextCursor?: string | null } };
const json = async (response: Response): Promise<Envelope> => (await response.json()) as Envelope;

let teamId: string;
let ada: ApiAuth;
let bob: ApiAuth;
let cy: ApiAuth;

beforeEach(async () => {
  teamId = await world(db);
  resetApiRates();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  [ada, bob, cy] = await Promise.all([apiAuth(db, "ada", ALL), apiAuth(db, "bob", ALL), apiAuth(db, "cy", ALL)]);
});
afterEach(() => vi.useRealTimers());

describe("webhooks (API-009)", () => {
  it("are not in the API: no route and no document entry", async () => {
    const { openApiDocument } = await import("@/features/api/openapi");
    const paths = Object.keys((openApiDocument("https://cal.test") as { paths: Record<string, unknown> }).paths);
    expect(paths.filter((p) => p.includes("webhook"))).toEqual([]);
    expect(existsSync(fileURLToPath(new URL("../../app/api/v1/webhooks", import.meta.url)))).toBe(false);
  });
});

describe("routing forms (API-009)", () => {
  let formId: string;
  let eventTypeId: string;
  const get = (key: ApiAuth, id: string, query = "") => responsesRoute.GET(send(key, "GET", `/routing-forms/${id}/responses${query}`), ctx({ id }));

  beforeEach(async () => {
    eventTypeId = await createEventType(db, "ada", form(), { defaultReminder: false });
    formId = await createRoutingForm(
      db,
      who("ada"),
      null,
      routingFormSchema.parse({
        name: "Contact",
        fields: [{ key: "team", label: "Team", type: "select", required: true, options: ["sales", "support"] }],
        rules: [{ id: "r-sales", match: "all", conditions: [{ field: "team", operator: "equals", value: ["sales"] }], action: { kind: "event_type", eventTypeId } }],
        fallback: { kind: "message", message: "We'll email you" },
      }),
    );
  });

  it("lists and shows the forms the caller manages, and nobody else's", async () => {
    const list = (await json(await formsRoute.GET(send(ada, "GET", "/routing-forms")))).data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: formId, name: "Contact", teamId: null, disabled: false });
    const shown = (await json(await formRoute.GET(send(ada, "GET", `/routing-forms/${formId}`), ctx({ id: formId })))).data;
    expect(shown.fields).toHaveLength(1);
    expect(shown.rules[0]).toMatchObject({ id: "r-sales", action: { kind: "event_type", eventTypeId } });
    expect(shown.fallback).toEqual({ kind: "message", message: "We'll email you" });

    expect((await json(await formsRoute.GET(send(bob, "GET", "/routing-forms")))).data).toEqual([]);
    expect((await formRoute.GET(send(bob, "GET", `/routing-forms/${formId}`), ctx({ id: formId }))).status).toBe(404);
    const noScope = await apiAuth(db, "ada", ["bookings:read"]);
    expect((await formsRoute.GET(send(noScope, "GET", "/routing-forms"))).status).toBe(403);
  });

  it("pages responses newest first and shows the booking that carries one", async () => {
    const ids: string[] = [];
    for (const team of ["sales", "support", "sales"]) {
      ids.push((await submitResponse(db, formId, { team })).responseId);
    }
    await db.insert(booking).values({
      id: "b1",
      uid: "uid-b1",
      manageTokenHash: "h-b1",
      icalUid: "ical-b1",
      eventTypeId,
      organizerId: "ada",
      status: "accepted",
      title: "Intro",
      startAt: new Date("2026-10-05T10:00:00Z"),
      endAt: new Date("2026-10-05T10:30:00Z"),
      timeZone: "UTC",
      routingFormResponseId: ids[2],
    });

    const first = await json(await get(ada, formId, "?limit=2"));
    expect(first.data.map((r: { id: string }) => r.id)).toEqual([ids[2], ids[1]]);
    expect(first.meta.nextCursor).toEqual(expect.any(String));
    const second = await json(await get(ada, formId, `?limit=2&cursor=${first.meta.nextCursor}`));
    expect(second.data).toHaveLength(1);
    expect(second.meta.nextCursor).toBeNull();
    const all = [...first.data, ...second.data];
    expect(new Set(all.map((r: { id: string }) => r.id))).toEqual(new Set(ids));

    const withBooking = all.find((r: { id: string }) => r.id === ids[2]);
    expect(withBooking).toMatchObject({ bookingUid: "uid-b1", answers: { team: "sales" }, matchedRuleId: "r-sales", action: { kind: "event_type" } });
    expect(withBooking.trace.length).toBeGreaterThan(0);
    const without = all.find((r: { id: string }) => r.id === ids[1]);
    expect(without).toMatchObject({ bookingUid: null, matchedRuleId: null, action: { kind: "message" } });

    const newest = withBooking.createdAt as string;
    expect((await json(await get(ada, formId, `?from=${encodeURIComponent(newest)}`))).data.map((r: { id: string }) => r.id)).toEqual([ids[2]]);
    expect((await json(await get(ada, formId, `?to=${encodeURIComponent(newest)}`))).data.map((r: { id: string }) => r.id)).toEqual([ids[1], ids[0]]);
    expect((await get(bob, formId)).status).toBe(404);
    expect((await get(ada, formId, "?cursor=not-a-cursor")).status).toBe(400);
    expect((await get(ada, formId, "?limit=0")).status).toBe(400);
  });
});

describe("workflows (API-009)", () => {
  let eventTypeId: string;
  const list = (key: ApiAuth, query: string) => workflowsRoute.GET(send(key, "GET", `/workflows${query}`));

  beforeEach(async () => {
    eventTypeId = await createEventType(db, "ada", form(), { defaultReminder: false });
    // Webhook steps are for admins: ada sets this one up as a server admin.
    await createWorkflow(
      db,
      await adminActor(db, "ada"),
      eventTypeId,
      workflowInputSchema.parse({
        name: "Notify",
        trigger: "booking_created",
        offsetMinutes: 0,
        enabled: true,
        steps: [
          { kind: "email", recipient: "attendees", address: null, subject: "Hi", body: "Hello" },
          { kind: "webhook", url: "https://hooks.example.com/in" },
        ],
      }),
      cipher as never,
    );
  });

  it("lists a scope's workflows with steps and never a webhook step's secret", async () => {
    const response = await list(ada, `?eventTypeId=${eventTypeId}`);
    const body = await json(response);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ name: "Notify", trigger: "booking_created", eventTypeId, teamId: null, routingFormId: null });
    expect(body.data[0].steps.map((s: { kind: string }) => s.kind)).toEqual(["email", "webhook"]);
    expect(body.data[0].steps[1].config).toEqual({ url: "https://hooks.example.com/in" });
    expect(JSON.stringify(body)).not.toContain("sealedSecret");
    expect((await json(await list(bob, `?eventTypeId=${eventTypeId}`))).data).toEqual([]);
  });

  it("answers for a team and a routing form, and wants exactly one filter", async () => {
    expect((await list(ada, `?eventTypeId=${eventTypeId}&teamId=${teamId}`)).status).toBe(400);
    expect((await list(ada, "")).status).toBe(400);
    await manager(db, teamId, "ada"); // a team's workflows are for its managers (an app never carries admin rights)
    expect((await list(ada, `?teamId=${teamId}`)).status).toBe(200);
    expect((await list(cy, `?teamId=${teamId}`)).status).toBe(403);
    expect((await list(bob, `?routingFormId=nope`)).status).toBe(404);
  });
});
