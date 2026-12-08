import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auditEvent } from "@/db/schema";
import type { TeamActor } from "@/features/teams/server/access";
import {
  adminCreateWebhook,
  adminDeleteWebhook,
  adminRollWebhookSecret,
  adminUpdateWebhook,
  WebhookError,
} from "@/features/webhooks/server/service";
import { createCipher } from "@/lib/crypto/encryption";
import { clearAuditLog, testDatabase } from "./helpers";
import { adminActor, world } from "./team-fixtures";

/** ADM-010: admin webhook changes are in the audit log, without secrets, header values or URL paths. */

const { db, close } = testDatabase();
afterAll(close);
const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });

vi.mock("@/lib/auth/session", async () => {
  const { user: users } = await import("@/db/schema");
  const { eq: same } = await import("drizzle-orm");
  return { requireUser: async () => (await db.select().from(users).where(same(users.id, "ada")))[0], getSession: async () => null };
});
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.2", "user-agent": "Audit test browser" }) }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", WEBHOOK_ALLOW_PRIVATE: true, TRUSTED_PROXIES: ["10.0.0.0/8"] }) }));
vi.mock("@/lib/crypto/encryption", async (orig) => {
  const real = await orig<typeof import("@/lib/crypto/encryption")>();
  return { ...real, cipherFromEnv: () => real.createCipher({ current: Buffer.alloc(32, 7).toString("base64") }) };
});

const actions = await import("@/features/webhooks/server/actions");

const events = (action?: string) => db.select().from(auditEvent).where(action ? eq(auditEvent.action, action) : undefined);
const URL_WITH_SECRETS = "https://user:pass@hooks.example.com/in/acme?token=abc";
let ada: TeamActor;

beforeEach(async () => {
  await world(db);
  ada = await adminActor(db, "ada");
  await clearAuditLog(db);
});

const create = () =>
  adminCreateWebhook(db, cipher, ada, { url: URL_WITH_SECRETS, triggers: ["BOOKING_CREATED"], scope: { kind: "organization" }, headers: { "X-Api-Key": "hidden" } });

describe("admin webhooks (ADM-010)", () => {
  it("records a new webhook by the origin of its URL, with its scope and triggers", async () => {
    const { id } = await create();
    const [event] = await events("webhook.created");
    expect(event).toMatchObject({ actorId: "ada", targetType: "webhook", targetId: id, targetLabel: "https://hooks.example.com", data: { scope: "organization", triggers: ["BOOKING_CREATED"] } });
    expect(JSON.stringify(event)).not.toMatch(/token=abc|pass|hidden/);
  });

  it("records the names of the changed keys only, and nothing when nothing changed", async () => {
    const { id } = await create();
    await clearAuditLog(db);
    await adminUpdateWebhook(db, cipher, ada, id, { triggers: ["BOOKING_CREATED"], active: true });
    expect(await events()).toEqual([]);
    await adminUpdateWebhook(db, cipher, ada, id, { url: "https://other.example.com/x?token=new", triggers: ["BOOKING_CANCELLED"], headers: { "X-Api-Key": "new-secret" } });
    const [event] = await events("webhook.updated");
    expect((event.data.keys as string[]).sort()).toEqual(["headers", "triggers", "url"]);
    expect(event.targetLabel).toBe("https://other.example.com");
    expect(JSON.stringify(event)).not.toMatch(/token=new|new-secret/);
  });

  it("records a rolled secret as a change of the secret, never the secret itself", async () => {
    const { id } = await create();
    await clearAuditLog(db);
    const secret = await adminRollWebhookSecret(db, cipher, ada, id);
    const [event] = await events("webhook.updated");
    expect(event.data).toEqual({ keys: ["secret"] });
    expect(JSON.stringify(event)).not.toContain(secret);
  });

  it("records a deleted webhook, and nothing for a non-admin or an unknown webhook", async () => {
    const { id } = await create();
    await clearAuditLog(db);
    const member: TeamActor = { id: "cy", role: "user" };
    await expect(adminDeleteWebhook(db, member, id)).rejects.toBeInstanceOf(WebhookError);
    await expect(adminUpdateWebhook(db, cipher, member, id, { active: false })).rejects.toBeInstanceOf(WebhookError);
    await expect(adminDeleteWebhook(db, ada, "nope")).rejects.toBeInstanceOf(WebhookError);
    expect(await events()).toEqual([]);
    await adminDeleteWebhook(db, ada, id);
    expect(await events("webhook.deleted")).toMatchObject([{ actorId: "ada", targetId: id, targetLabel: "https://hooks.example.com" }]);
  });

  it("records the admin's address and user agent from the action", async () => {
    const { id } = await create();
    await clearAuditLog(db);
    await actions.setWebhookActiveAction(id, false);
    expect(await events("webhook.updated")).toMatchObject([
      { actorId: "ada", actorLabel: "Ada <ada@example.com>", ip: "203.0.113.9", userAgent: "Audit test browser", data: { keys: ["active"] } },
    ]);
  });
});
