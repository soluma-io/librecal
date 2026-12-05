import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { booking, webhook, webhookDelivery } from "@/db/schema";
import { answerConnect, pollConnect, startConnect } from "@/features/api/server/connect";
import { createEventType } from "@/features/event-types/server/service";
import { routingFormSchema } from "@/features/routing-forms/schemas";
import { createForm as createRoutingForm, submitResponse } from "@/features/routing-forms/server/service";
import { listMyTeams } from "@/features/teams/server/service";
import { workflowInputSchema } from "@/features/workflows/schemas";
import { createWorkflow } from "@/features/workflows/server/service";
import { createWebhookDeliverHandler } from "@/features/webhooks/server/deliver";
import { resetApiRates } from "@/lib/api/auth";
import { testDatabase } from "./helpers";
import { form, NOW, world } from "./team-fixtures";

/** Webhooks, routing forms and workflows through the REST API (API-009). */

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

const hooks = await import("@/app/api/v1/webhooks/route");
const hook = await import("@/app/api/v1/webhooks/[id]/route");
const deliveriesRoute = await import("@/app/api/v1/webhooks/[id]/deliveries/route");
const redeliverRoute = await import("@/app/api/v1/webhooks/[id]/deliveries/[deliveryId]/redeliver/route");
const pingRoute = await import("@/app/api/v1/webhooks/[id]/ping/route");
const formsRoute = await import("@/app/api/v1/routing-forms/route");
const formRoute = await import("@/app/api/v1/routing-forms/[id]/route");
const responsesRoute = await import("@/app/api/v1/routing-forms/[id]/responses/route");
const workflowsRoute = await import("@/app/api/v1/workflows/route");

const ALL = ["webhooks:read", "webhooks:write", "routing_forms:read", "workflows:read"];
async function keyFor(userId: string, scopes: string[] = ALL) {
  const flow = await startConnect(db, { appName: "Test app", scopes, now: NOW });
  expect(await answerConnect(db, { loginToken: flow.loginToken, userId, allow: true, now: NOW })).toBe(true);
  const polled = await pollConnect(db, { pollToken: flow.pollToken, now: NOW });
  if (polled.state !== "approved") throw new Error(polled.state);
  return polled.key;
}

const BASE = "https://cal.test/api/v1";
const headers = (key: string) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
const send = (key: string, method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, headers: headers(key), body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;
// The envelope's data is whatever each route returns; the tests assert on its shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Envelope = { data: any; error: { code: string; message: string } | null; meta: { nextCursor?: string | null } };
const json = async (response: Response): Promise<Envelope> => (await response.json()) as Envelope;

const URL1 = "https://hooks.example.com/in";
const create = (key: string, body: Record<string, unknown> = {}) => hooks.POST(send(key, "POST", "/webhooks", { url: URL1, triggers: ["BOOKING_CREATED"], ...body }));
const getHook = (key: string, id: string, query = "") => hook.GET(send(key, "GET", `/webhooks/${id}${query}`), ctx({ id }));
const patchHook = (key: string, id: string, body: unknown, query = "") => hook.PATCH(send(key, "PATCH", `/webhooks/${id}${query}`, body), ctx({ id }));
const ping = (key: string, id: string, query = "") => pingRoute.POST(send(key, "POST", `/webhooks/${id}/ping${query}`), ctx({ id }));

/** Sends the newest delivery of a webhook through the real handler and returns what went out. */
async function sendLatest(id: string) {
  const [latest] = await db.select().from(webhookDelivery).where(eq(webhookDelivery.webhookId, id));
  const sent: RequestInit[] = [];
  const fetch = async (_url: string, init?: RequestInit) => {
    sent.push(init!);
    return new Response(null, { status: 200 });
  };
  await createWebhookDeliverHandler({ db, cipher: cipher as never, allowPrivate: true, fetch })([{ id: "j", data: { deliveryId: latest.id } }]);
  return new Headers(sent[0].headers);
}

let teamId: string;
let ada: string;
let bob: string;
let cy: string;

beforeEach(async () => {
  await world(db);
  teamId = (await listMyTeams(db, "ada"))[0].id;
  resetApiRates();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  [ada, bob, cy] = await Promise.all([keyFor("ada"), keyFor("bob"), keyFor("cy")]);
});
afterEach(() => vi.useRealTimers());

describe("webhooks (API-009)", () => {
  it("creates with the secret once, edits a header, pings and pages deliveries", async () => {
    const created = await create(ada);
    expect(created.status).toBe(201);
    const { data } = await json(created);
    expect(data.secret).toMatch(/^whsec_/);
    expect(data).toMatchObject({ url: URL1, teamId: null, active: true, headerNames: [], triggers: ["BOOKING_CREATED"] });

    const fetched = (await json(await getHook(ada, data.id))).data;
    expect(fetched.secret).toBeUndefined();
    expect(JSON.stringify(fetched)).not.toContain("whsec_");

    const patched = await json(await patchHook(ada, data.id, { headers: { "X-Key": "s3cret" } }));
    expect(patched.data.headerNames).toEqual(["X-Key"]);
    expect(JSON.stringify(patched)).not.toContain("s3cret");
    expect(JSON.stringify((await json(await hooks.GET(send(ada, "GET", "/webhooks")))).data)).not.toContain("s3cret");

    expect((await ping(ada, data.id)).status).toBe(202);
    expect((await ping(ada, data.id)).status).toBe(202);
    const page1 = await json(await deliveriesRoute.GET(send(ada, "GET", `/webhooks/${data.id}/deliveries?limit=1`), ctx({ id: data.id })));
    expect(page1.data).toHaveLength(1);
    expect(page1.data[0]).toMatchObject({ trigger: "PING", status: "pending" });
    expect(page1.meta.nextCursor).toEqual(expect.any(String));
    const page2 = await json(await deliveriesRoute.GET(send(ada, "GET", `/webhooks/${data.id}/deliveries?limit=1&cursor=${page1.meta.nextCursor}`), ctx({ id: data.id })));
    expect(page2.data).toHaveLength(1);
    expect(page2.data[0].id).not.toBe(page1.data[0].id);
    expect(page2.meta.nextCursor).toBeNull();
  });

  it("keeps options across partial edits", async () => {
    const { data } = await json(await create(ada, { headers: { "X-Key": "s3cret" }, payloadTemplate: '{"t":"{{trigger}}"}' }));
    const stored = async () => {
      const [row] = await db.select().from(webhook).where(eq(webhook.id, data.id));
      return row;
    };
    // Only the template changes: the header stays and the next request carries it.
    await patchHook(ada, data.id, { payloadTemplate: '{"u":"{{trigger}}"}' });
    expect((await stored()).payloadTemplate).toBe('{"u":"{{trigger}}"}');
    await ping(ada, data.id);
    expect((await sendLatest(data.id)).get("x-key")).toBe("s3cret");

    // Triggers leave both alone.
    const afterTriggers = (await json(await patchHook(ada, data.id, { triggers: ["BOOKING_CANCELLED"] }))).data;
    expect(afterTriggers).toMatchObject({ triggers: ["BOOKING_CANCELLED"], headerNames: ["X-Key"], payloadTemplate: '{"u":"{{trigger}}"}' });

    // Clearing the headers keeps the template; clearing the template keeps the headers.
    const cleared = (await json(await patchHook(ada, data.id, { headers: null }))).data;
    expect(cleared).toMatchObject({ headerNames: [], payloadTemplate: '{"u":"{{trigger}}"}' });
    expect((await stored()).customHeadersSealed).toBeNull();
    await patchHook(ada, data.id, { headers: { "X-Other": "1" } });
    const noTemplate = (await json(await patchHook(ada, data.id, { payloadTemplate: null }))).data;
    expect(noTemplate).toMatchObject({ headerNames: ["X-Other"], payloadTemplate: null });

    const paused = (await json(await patchHook(ada, data.id, { active: false }))).data;
    expect(paused).toMatchObject({ active: false, headerNames: ["X-Other"] });
  });

  it("refuses a url on PATCH, bad bodies and bad headers", async () => {
    const { data } = await json(await create(ada));
    const withUrl = await patchHook(ada, data.id, { url: "https://other.example.com" });
    expect(withUrl.status).toBe(400);
    expect((await json(withUrl)).error?.code).toBe("validation_failed");
    expect((await patchHook(ada, data.id, { headers: { Host: "x" } })).status).toBe(400);
    expect((await patchHook(ada, data.id, { payloadTemplate: '{"a": {{trigger}}' })).status).toBe(400);
    expect((await create(ada, { url: "http://hooks.example.com/in", triggers: [] })).status).toBe(400);
    expect((await create(ada, { url: "ftp://hooks.example.com" })).status).toBe(400);
    expect((await json(await getHook(ada, data.id))).data.headerNames).toEqual([]);
  });

  it("lets a team admin manage team webhooks and keeps members and others out", async () => {
    const created = await create(bob, { teamId });
    expect(created.status).toBe(201);
    const { data } = await json(created);
    expect(data.teamId).toBe(teamId);

    expect((await create(cy, { teamId })).status).toBe(403);
    expect((await hooks.GET(send(cy, "GET", `/webhooks?teamId=${teamId}`))).status).toBe(403);
    expect((await patchHook(cy, data.id, { active: false }, `?teamId=${teamId}`)).status).toBe(403);
    expect((await json(await hooks.GET(send(bob, "GET", `/webhooks?teamId=${teamId}`)))).data.map((h: { id: string }) => h.id)).toEqual([data.id]);
    expect((await json(await hooks.GET(send(bob, "GET", "/webhooks")))).data).toEqual([]);
    // A team webhook is not reachable without its team, and ada (owner) sees it with it.
    expect((await getHook(bob, data.id)).status).toBe(404);
    expect((await getHook(ada, data.id, `?teamId=${teamId}`)).status).toBe(200);

    expect((await ping(bob, data.id, `?teamId=${teamId}`)).status).toBe(202);
    expect((await ping(cy, data.id, `?teamId=${teamId}`)).status).toBe(403);
    expect((await hook.DELETE(send(bob, "DELETE", `/webhooks/${data.id}?teamId=${teamId}`), ctx({ id: data.id }))).status).toBe(200);
    expect(await db.select().from(webhook).where(eq(webhook.id, data.id))).toHaveLength(0);
  });

  it("hides a webhook from other users and checks the scope", async () => {
    const { data } = await json(await create(ada));
    expect((await getHook(bob, data.id)).status).toBe(404);
    expect((await patchHook(bob, data.id, { active: false })).status).toBe(404);
    expect((await ping(bob, data.id)).status).toBe(404);
    expect((await hook.DELETE(send(bob, "DELETE", `/webhooks/${data.id}`), ctx({ id: data.id }))).status).toBe(404);
    expect((await deliveriesRoute.GET(send(bob, "GET", `/webhooks/${data.id}/deliveries`), ctx({ id: data.id }))).status).toBe(404);

    const readOnly = await keyFor("ada", ["webhooks:read"]);
    expect((await create(readOnly)).status).toBe(403);
    expect((await getHook(readOnly, data.id)).status).toBe(200);
    expect((await patchHook(readOnly, data.id, { active: false })).status).toBe(403);
    const noScope = await keyFor("ada", ["bookings:read"]);
    expect((await hooks.GET(send(noScope, "GET", "/webhooks"))).status).toBe(403);
  });

  it("retries only failed deliveries of the webhook in the path", async () => {
    const { data } = await json(await create(ada));
    const other = (await json(await create(ada))).data;
    await ping(ada, data.id);
    const [delivery] = await db.select().from(webhookDelivery).where(eq(webhookDelivery.webhookId, data.id));
    const redeliver = (key: string, id: string, deliveryId: string) =>
      redeliverRoute.POST(send(key, "POST", `/webhooks/${id}/deliveries/${deliveryId}/redeliver`), ctx({ id, deliveryId }));

    expect((await redeliver(ada, data.id, delivery.id)).status).toBe(409);
    await db.update(webhookDelivery).set({ status: "failed", error: "HTTP 500" }).where(eq(webhookDelivery.id, delivery.id));
    expect((await redeliver(bob, data.id, delivery.id)).status).toBe(404);
    expect((await redeliver(ada, other.id, delivery.id)).status).toBe(404);
    const done = await redeliver(ada, data.id, delivery.id);
    expect(done.status).toBe(202);
    expect((await json(done)).data).toEqual({ deliveryId: delivery.id });
    const [after] = await db.select().from(webhookDelivery).where(eq(webhookDelivery.id, delivery.id));
    expect(after).toMatchObject({ status: "pending", error: null });
  });
});

describe("routing forms (API-009)", () => {
  let formId: string;
  let eventTypeId: string;
  const get = (key: string, id: string, query = "") => responsesRoute.GET(send(key, "GET", `/routing-forms/${id}/responses${query}`), ctx({ id }));

  beforeEach(async () => {
    eventTypeId = await createEventType(db, "ada", form(), { defaultReminder: false });
    formId = await createRoutingForm(
      db,
      "ada",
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
    const noScope = await keyFor("ada", ["webhooks:read"]);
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
  const list = (key: string, query: string) => workflowsRoute.GET(send(key, "GET", `/workflows${query}`));

  beforeEach(async () => {
    eventTypeId = await createEventType(db, "ada", form(), { defaultReminder: false });
    await createWorkflow(
      db,
      "ada",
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
    expect((await list(ada, `?teamId=${teamId}`)).status).toBe(200);
    expect((await list(cy, `?teamId=${teamId}`)).status).toBe(403);
    expect((await list(bob, `?routingFormId=nope`)).status).toBe(404);
  });
});
