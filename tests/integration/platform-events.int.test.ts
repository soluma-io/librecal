import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import type { Job } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { organization, user } from "@/db/schema";
import { currentOrganization } from "@/db/tenant";
import { verifySignature } from "@/features/webhooks/signature";
import { createPlatformEventHandler, PLATFORM_USER_AGENT } from "@/jobs/platform-event";
import { createPlatformUsageHandler } from "@/jobs/platform-usage";
import type { QueuePayload } from "@/lib/jobs/queues";
import { resetDatabase, testDatabase } from "./helpers";
import { removeOtherOrganizations } from "./tenant-helpers";

/**
 * The control plane hears about organizations (ADR-0023, Stage 5): each event is one signed POST
 * that is retried until it gets a 2xx, and seat counts are sent when, and only when, they change.
 */

const SECRET = "platform-secret-platform-secret-0000";
const NOW = Date.UTC(2027, 0, 4, 9);

type Received = { headers: IncomingHttpHeaders; body: string };

let server: Server;
let url: string;
let received: Received[] = [];
let answer = 200;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      received.push({ headers: req.headers, body });
      res.writeHead(answer, { "content-type": "text/plain" }).end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/meetpad/events`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  received = [];
  answer = 200;
});

const eventJob = (data: QueuePayload<"platformEvent">, organizationId = "org_a") =>
  ({ id: "6f1c2b9e-1d2a-4c55-9a43-0b8e2f6f9e11", data: { ...data, organizationId } }) as unknown as Job<QueuePayload<"platformEvent">>;

const suspended: QueuePayload<"platformEvent"> = { type: "organization.suspended", occurredAt: NOW, data: { status: "suspended", previousStatus: "active" } };

describe("the event handler", () => {
  it("POSTs the event signed like a webhook", async () => {
    const handler = createPlatformEventHandler({ url, secret: SECRET, now: () => NOW });
    await handler([eventJob(suspended)]);
    expect(received).toHaveLength(1);
    const [{ headers, body }] = received;
    expect(JSON.parse(body)).toEqual({
      id: "6f1c2b9e-1d2a-4c55-9a43-0b8e2f6f9e11",
      type: "organization.suspended",
      occurredAt: new Date(NOW).toISOString(),
      organizationId: "org_a",
      data: { status: "suspended", previousStatus: "active" },
    });
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["user-agent"]).toBe(PLATFORM_USER_AGENT);
    expect(headers["x-meetpad-event"]).toBe("organization.suspended");
    expect(headers["x-meetpad-delivery"]).toBe("6f1c2b9e-1d2a-4c55-9a43-0b8e2f6f9e11");
    expect(headers["x-opencalendar-signature"]).toBeUndefined();
    const header = headers["x-meetpad-signature"] as string;
    expect(verifySignature({ secret: SECRET, body, header, nowSeconds: Math.floor(NOW / 1000) })).toBe(true);
    expect(verifySignature({ secret: "another-secret-another-secret-00000", body, header, nowSeconds: Math.floor(NOW / 1000) })).toBe(false);
  });

  it("throws on any answer but 2xx, so the queue retries it", async () => {
    const handler = createPlatformEventHandler({ url, secret: SECRET });
    answer = 500;
    await expect(handler([eventJob(suspended)])).rejects.toThrow("500");
    answer = 302;
    await expect(handler([eventJob(suspended)])).rejects.toThrow();
    answer = 204;
    await handler([eventJob(suspended)]);
    expect(received).toHaveLength(3);
  });

  it("throws when the control plane can't be reached", async () => {
    const handler = createPlatformEventHandler({ url: "http://127.0.0.1:1/events", secret: SECRET });
    await expect(handler([eventJob(suspended)])).rejects.toThrow();
  });

  it("sends nothing without a URL", async () => {
    await createPlatformEventHandler({ url: undefined, secret: undefined })([eventJob(suspended)]);
    expect(received).toHaveLength(0);
  });
});

describe("the usage cron", () => {
  let owner: ReturnType<typeof testDatabase>;
  type Queued = { organizationId: string | undefined; payload: QueuePayload<"platformEvent"> };
  let queued: Queued[];
  let failEnqueue = false;

  beforeAll(() => {
    owner = testDatabase();
  });
  afterAll(async () => {
    await resetDatabase(owner.db);
    await removeOtherOrganizations(owner.db);
    await owner.close();
  });
  beforeEach(async () => {
    queued = [];
    failEnqueue = false;
    await resetDatabase(owner.db);
    await removeOtherOrganizations(owner.db);
    await owner.db.insert(organization).values([
      { id: "org_a", name: "A", slug: "org_a", seatLimit: 5 },
      { id: "org_b", name: "B", slug: "org_b" },
    ]);
    await owner.db.insert(user).values([
      { id: "a1", organizationId: "org_a", name: "One", email: "one@example.com", emailVerified: true },
      { id: "a2", organizationId: "org_a", name: "Two", email: "two@example.com", emailVerified: true },
      { id: "b1", organizationId: "org_b", name: "One", email: "one@example.com", emailVerified: true },
    ]);
  });
  afterEach(() => {
    failEnqueue = false;
  });

  const cron = (enabled = true) =>
    createPlatformUsageHandler({
      db: owner.db,
      enabled,
      now: () => NOW,
      enqueue: async (_tx, payload) => {
        if (failEnqueue) throw new Error("queue away");
        queued.push({ organizationId: await currentOrganization(), payload });
      },
    });
  const reported = async (id: string) => (await owner.db.select({ seats: organization.reportedSeats }).from(organization).where(eq(organization.id, id)))[0].seats;
  const seatsOf = (org: string) => queued.filter((q) => q.organizationId === org).map((q) => q.payload.data);

  it("sends each organization's seats once, as that organization, and again only after a change", async () => {
    await cron()();
    expect(queued.every((q) => q.payload.type === "organization.seats_changed" && q.payload.occurredAt === NOW)).toBe(true);
    expect(seatsOf("org_a")).toEqual([{ seats: 2, previousSeats: null, seatLimit: 5 }]);
    expect(seatsOf("org_b")).toEqual([{ seats: 1, previousSeats: null, seatLimit: null }]);
    expect(await reported("org_a")).toBe(2);

    queued = [];
    await cron()();
    expect(queued).toEqual([]);

    // A disabled account frees its seat; a new one takes one.
    await owner.db.update(user).set({ disabledAt: new Date() }).where(eq(user.id, "a2"));
    await owner.db.insert(user).values({ id: "b2", organizationId: "org_b", name: "Two", email: "two@example.com", emailVerified: true });
    await cron()();
    expect(seatsOf("org_a")).toEqual([{ seats: 1, previousSeats: 2, seatLimit: 5 }]);
    expect(seatsOf("org_b")).toEqual([{ seats: 2, previousSeats: 1, seatLimit: null }]);

    queued = [];
    await cron()();
    expect(queued).toEqual([]);
  });

  it("keeps the count unsent when the event can't be queued, and sends it next time", async () => {
    failEnqueue = true;
    await expect(cron()()).rejects.toThrow("queue away");
    expect(await reported("org_a")).toBeNull();
    failEnqueue = false;
    await cron()();
    expect(seatsOf("org_a")).toEqual([{ seats: 2, previousSeats: null, seatLimit: 5 }]);
  });

  it("does nothing when switched off", async () => {
    await cron(false)();
    expect(queued).toEqual([]);
    expect(await reported("org_a")).toBeNull();
  });
});
