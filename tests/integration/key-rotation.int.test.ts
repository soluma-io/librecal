import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { credential, delegationCredential, paymentSettings, user, webhook } from "@/db/schema";
import { loadSmtpOverride, saveSmtpOverride } from "@/features/mail/server/smtp-override";
import { createCipher } from "@/lib/crypto/encryption";
import { rotateKeys } from "@/lib/crypto/rotate";
import { resetDatabase, TEST_ORGANIZATION, testDatabase } from "./helpers";

const { db, close } = testDatabase();
afterAll(close);

const OLD = Buffer.alloc(32, 1).toString("base64");
const NEW = Buffer.alloc(32, 2).toString("base64");

describe("rotate-keys (NFR-007)", () => {
  beforeEach(async () => {
    await resetDatabase(db);
    await db.execute(sql`TRUNCATE "credential", "webhook" CASCADE`);
    await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com", emailVerified: true });
  });

  it("re-encrypts a delegation's key (INT-020)", async () => {
    const old = createCipher({ current: OLD });
    const sealed = old.encrypt('{"clientSecret":"s3cret"}', "d1");
    await db.insert(delegationCredential).values({ id: "d1", provider: "microsoft", domain: "example.com", clientLabel: "app", encryptedPayload: sealed });
    expect(await rotateKeys(db, createCipher({ current: NEW, previous: OLD }))).toMatchObject({ delegation_credential: { checked: 1, reencrypted: 1 } });
    const [d] = await db.select().from(delegationCredential).where(eq(delegationCredential.id, "d1"));
    expect(createCipher({ current: NEW }).forOrganization(TEST_ORGANIZATION).decrypt(d.encryptedPayload, "d1")).toBe('{"clientSecret":"s3cret"}');
  });

  it("re-encrypts values under the previous key with the current one, idempotently", async () => {
    const old = createCipher({ current: OLD });
    await db.insert(credential).values({ id: "c1", userId: "u1", provider: "caldav", label: "a", encryptedPayload: old.encrypt('{"password":"s3cret"}', "c1") });
    await db.insert(webhook).values({ id: "w1", ownerUserId: "u1", url: "https://example.com/hook", encryptedSecret: old.encrypt("whsec", "w1"), triggers: ["BOOKING_CREATED"] });

    const rotating = createCipher({ current: NEW, previous: OLD });
    expect(await rotateKeys(db, rotating)).toMatchObject({ credential: { checked: 1, reencrypted: 1 }, webhook: { checked: 1, reencrypted: 1 } });
    expect(await rotateKeys(db, rotating)).toMatchObject({ credential: { reencrypted: 0 }, webhook: { reencrypted: 0 } });

    // The old key can now be dropped; the values are bound to their organization.
    const onlyNew = createCipher({ current: NEW }).forOrganization(TEST_ORGANIZATION);
    const [c] = await db.select().from(credential).where(eq(credential.id, "c1"));
    const [w] = await db.select().from(webhook).where(eq(webhook.id, "w1"));
    expect(onlyNew.decrypt(c.encryptedPayload, "c1")).toBe('{"password":"s3cret"}');
    expect(onlyNew.decrypt(w.encryptedSecret, "w1")).toBe("whsec");
  });

  it("re-encrypts the instance's saved Stripe keys", async () => {
    await db.execute(sql`TRUNCATE "payment_settings"`);
    const old = createCipher({ current: OLD });
    await db.insert(paymentSettings).values({
      secretKeySealed: old.encrypt("sk_test_abc", "payment_settings:secret_key"),
      webhookSecretSealed: old.encrypt("whsec_abc", "payment_settings:webhook_secret"),
    });
    const report = await rotateKeys(db, createCipher({ current: NEW, previous: OLD }));
    expect(report).toMatchObject({ payment_settings_secret_key: { reencrypted: 1, failed: [] }, payment_settings_webhook_secret: { reencrypted: 1, failed: [] } });
    const onlyNew = createCipher({ current: NEW }).forOrganization(TEST_ORGANIZATION);
    const [row] = await db.select().from(paymentSettings);
    expect(onlyNew.decrypt(row.secretKeySealed!, "payment_settings:secret_key")).toBe("sk_test_abc");
    expect(onlyNew.decrypt(row.webhookSecretSealed!, "payment_settings:webhook_secret")).toBe("whsec_abc");
  });

  it("binds values sealed before 0.30 to their organization, with no key change (ADR-0023)", async () => {
    const current = createCipher({ current: NEW });
    await db.insert(credential).values({ id: "c1", userId: "u1", provider: "caldav", label: "a", encryptedPayload: current.encrypt('{"password":"s3cret"}', "c1") });
    await db.execute(sql`TRUNCATE "payment_settings"`);
    await db.insert(paymentSettings).values({ secretKeySealed: current.encrypt("sk_test_abc", "payment_settings:secret_key"), webhookSecretSealed: current.encrypt("whsec_abc", "payment_settings:webhook_secret") });
    // Still readable before the rotation: the organization's cipher falls back to the old associated data.
    const ours = current.forOrganization(TEST_ORGANIZATION);
    expect(ours.needsReencryption((await db.select().from(paymentSettings))[0].secretKeySealed!, "payment_settings:secret_key")).toBe(true);
    expect(await rotateKeys(db, current)).toMatchObject({ credential: { reencrypted: 1 }, payment_settings_secret_key: { reencrypted: 1 }, payment_settings_webhook_secret: { reencrypted: 1 } });
    expect(await rotateKeys(db, current)).toMatchObject({ credential: { reencrypted: 0 }, payment_settings_secret_key: { reencrypted: 0 } });
    const [row] = await db.select().from(paymentSettings);
    const [c] = await db.select().from(credential).where(eq(credential.id, "c1"));
    expect(ours.decrypt(row.secretKeySealed!, "payment_settings:secret_key")).toBe("sk_test_abc");
    expect(ours.decrypt(c.encryptedPayload, "c1")).toBe('{"password":"s3cret"}');
    // Bound now: neither another organization nor the bare associated data opens them.
    expect(() => current.forOrganization("elsewhere").decrypt(row.secretKeySealed!, "payment_settings:secret_key")).toThrow();
    expect(() => current.decrypt(row.secretKeySealed!, "payment_settings:secret_key")).toThrow();
  });

  it("re-seals an organization's own SMTP settings", async () => {
    const settings = { host: "smtp.x.test", port: 587, secure: false, from: "mail@x.test" };
    await saveSmtpOverride(db, createCipher({ current: OLD }), TEST_ORGANIZATION, settings);
    const rotating = createCipher({ current: NEW, previous: OLD });
    expect(await rotateKeys(db, rotating)).toMatchObject({ smtp_override: { checked: 1, reencrypted: 1, failed: [] } });
    expect(await rotateKeys(db, rotating)).toMatchObject({ smtp_override: { reencrypted: 0 } });
    expect(await loadSmtpOverride(db, createCipher({ current: NEW }), TEST_ORGANIZATION)).toEqual(settings);
  });

  it("reports values readable with neither key and still rotates the rest", async () => {
    const stranger = createCipher({ current: Buffer.alloc(32, 3).toString("base64") });
    const old = createCipher({ current: OLD });
    await db.insert(credential).values([
      { id: "c1", userId: "u1", provider: "caldav", label: "a", encryptedPayload: stranger.encrypt("x", "c1") },
      { id: "c2", userId: "u1", provider: "caldav", label: "b", encryptedPayload: old.encrypt("y", "c2") },
    ]);
    const report = await rotateKeys(db, createCipher({ current: NEW, previous: OLD }));
    expect(report.credential).toEqual({ checked: 2, reencrypted: 1, failed: ["c1"] });
  });
});
