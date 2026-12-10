import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/client";
import { ipRateLimit, organization } from "@/db/schema";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { createSmsSendHandler, type SmsSendDeps } from "@/jobs/sms-send";
import { createCipher } from "@/lib/crypto/encryption";
import { resetDatabase, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, removeOtherOrganizations } from "./tenant-helpers";

/**
 * SMS caps per organization (ADR-0023, Stage 4): each organization counts its own messages, and
 * the server counts all of them on top, so spreading over organizations doesn't multiply what the
 * shared SMS account sends.
 */

const A = "org_a";
const B = "org_b";
const NOW = Date.parse("2026-10-01T08:00:00Z");
const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });

let owner: ReturnType<typeof testDatabase>;
let app: { db: Database; close: () => Promise<void> };

beforeAll(async () => {
  owner = testDatabase();
  await createAppRole(owner.db);
  app = createTenantDatabase(appRoleUrl(owner.url), 2);
});

afterAll(async () => {
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await app.close();
  await owner.close();
});

beforeEach(async () => {
  vi.stubEnv("MULTI_TENANT", "true");
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  for (const org of [A, B]) await owner.db.insert(organization).values({ id: org, name: org, slug: org });
  return () => vi.unstubAllEnvs();
});

/** An SMS sender with the given caps that records what it sends, run as an organization. */
function smsWith(caps: Pick<SmsSendDeps, "perNumberDaily" | "dailyLimit" | "serverDailyLimit">) {
  const sent: { org: string; to: string }[] = [];
  let n = 0;
  const send = (org: string, to: string) =>
    runAsTenant(org, () =>
      createSmsSendHandler({
        db: app.db,
        cipher,
        now: () => NOW,
        ...caps,
        sms: { provider: "http", send: async (message) => (sent.push({ org, to: message.to }), { ok: true, providerId: "p" }) },
      })([{ id: `sms-${++n}`, data: { to, sealedBody: cipher.encrypt("Hi") } }]),
    );
  return { send, sent };
}

describe("SMS caps", () => {
  it("counts each organization's daily cap on its own", async () => {
    const { send, sent } = smsWith({ dailyLimit: () => 2 });
    for (const to of ["+14155550101", "+14155550102", "+14155550103"]) await send(A, to);
    expect(sent.filter((s) => s.org === A)).toHaveLength(2);
    // A is at its cap; B is not.
    await send(B, "+14155550104");
    await send(B, "+14155550105");
    expect(sent.filter((s) => s.org === B)).toHaveLength(2);
  });

  it("caps one number across organizations, keeping only a hash of it server-wide", async () => {
    const { send, sent } = smsWith({ perNumberDaily: 3 });
    const to = "+14155550110";
    await send(A, to);
    await send(A, to);
    await send(B, to);
    // Each organization is below 3 for this number; the server is at 3.
    await send(B, to);
    await send(A, to);
    expect(sent).toHaveLength(3);
    // Another number is unaffected.
    await send(B, "+14155550111");
    expect(sent).toHaveLength(4);
    const keys = (await owner.db.select({ key: ipRateLimit.key }).from(ipRateLimit)).map((r) => r.key);
    expect(keys.some((key) => key.startsWith("sms:to:"))).toBe(true);
    expect(keys.join(" ")).not.toContain("4155550110");
  });

  it("stops every organization at SMS_SERVER_DAILY_LIMIT", async () => {
    const { send, sent } = smsWith({ serverDailyLimit: 3 });
    await send(A, "+14155550120");
    await send(A, "+14155550121");
    await send(B, "+14155550122");
    await send(B, "+14155550123");
    await send(A, "+14155550124");
    expect(sent.map((s) => s.to)).toEqual(["+14155550120", "+14155550121", "+14155550122"]);
  });

  it("has no server-wide daily cap unless one is set", async () => {
    const { send, sent } = smsWith({ dailyLimit: 2 });
    for (const org of [A, B]) for (const to of ["+14155550130", "+14155550131"]) await send(org, to);
    expect(sent).toHaveLength(4);
    const keys = (await owner.db.select({ key: ipRateLimit.key }).from(ipRateLimit)).map((r) => r.key);
    expect(keys).not.toContain("sms:server");
  });
});
