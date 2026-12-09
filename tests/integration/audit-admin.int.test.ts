import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { account, app, auditEvent, booking, eventType, organizationSettings, payment, user } from "@/db/schema";
import { resetTwoFactorByEmail } from "@/features/account/server/two-factor";
import { setDisabledBySubject } from "@/features/admin-users/server/by-subject";
import { invalidateInstanceSettings } from "@/features/instance/server/service";
import { OIDC_PROVIDER_ID } from "@/lib/auth/oidc";
import { clearAuditLog, resetDatabase, TEST_ORGANIZATION, testDatabase } from "./helpers";

/**
 * ADM-010: what admins do to accounts, apps and the instance settings is in the audit log, with
 * the admin, the target, the client address and the user agent, and never a secret or a value.
 */

const { db, close } = testDatabase();
afterAll(close);

const UA = "Audit test browser";
let signedIn = "ada";

vi.mock("@/lib/auth/session", async () => {
  const { user: users } = await import("@/db/schema");
  const { eq: same } = await import("drizzle-orm");
  const current = async () => (await db.select().from(users).where(same(users.id, signedIn)))[0];
  return {
    requireAdminAction: async () => {
      const me = await current();
      return me?.role === "admin" ? me : null;
    },
    requireSignedIn: current,
    getSession: async () => null,
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.7, 203.0.113.9, 10.0.0.2", "user-agent": UA }) }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", TRUSTED_PROXIES: ["10.0.0.0/8"] }) }));

const users = await import("@/features/admin-users/server/actions");
const twoFactor = await import("@/features/account/server/two-factor-actions");
const apps = await import("@/features/apps/server/actions");
const instance = await import("@/features/instance/server/actions");

const ADA = { actorId: "ada", actorLabel: "Ada Admin <ada@example.com>", ip: "203.0.113.9", userAgent: UA };
const events = () => db.select().from(auditEvent).orderBy(asc(auditEvent.at), asc(auditEvent.id));
const form = (fields: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) for (const v of [value].flat()) data.append(key, v);
  return data;
};
const idle = { status: "idle" } as const;

beforeEach(async () => {
  await resetDatabase(db);
  await clearAuditLog(db);
  invalidateInstanceSettings();
  signedIn = "ada";
  await db.insert(user).values([
    { id: "ada", name: "Ada Admin", email: "ada@example.com", role: "admin", emailVerified: true },
    { id: "grace", name: "Grace", email: "grace@example.com", emailVerified: true, twoFactorEnabled: true },
  ]);
});

describe("account changes by an admin (ADM-010)", () => {
  it("records a role change with the old and new role", async () => {
    expect(await users.setUserRoleAction(idle, form({ userId: "grace", role: "admin" }))).toMatchObject({ status: "success" });
    expect(await events()).toEqual([
      expect.objectContaining({ action: "user.role_changed", ...ADA, targetType: "user", targetId: "grace", targetLabel: "grace@example.com", data: { from: "user", to: "admin" } }),
    ]);
  });

  it("records disabling and enabling an account", async () => {
    await users.setUserDisabledAction(idle, form({ userId: "grace", disabled: "true" }));
    await users.setUserDisabledAction(idle, form({ userId: "grace", disabled: "false" }));
    expect((await events()).map((e) => [e.action, e.targetId, e.actorId, e.ip])).toEqual([
      ["user.disabled", "grace", "ada", "203.0.113.9"],
      ["user.enabled", "grace", "ada", "203.0.113.9"],
    ]);
  });

  it("records nothing for a refused change", async () => {
    expect(await users.setUserRoleAction(idle, form({ userId: "ada", role: "user" }))).toMatchObject({ status: "error" }); // last admin
    expect(await events()).toEqual([]);
  });

  it("records a deletion once the account is gone, keeping its address", async () => {
    expect(await users.deleteUserAction(idle, form({ userId: "grace", confirm: "grace@example.com" }))).toMatchObject({ status: "success" });
    expect(await db.select().from(user).where(eq(user.id, "grace"))).toEqual([]);
    expect(await events()).toEqual([
      expect.objectContaining({ action: "user.deleted", ...ADA, targetId: "grace", targetLabel: "grace@example.com", data: { cancelledBookings: 0 } }),
    ]);
  });

  it("refuses to delete an account whose money can't be settled with payments off, before changing it (PAY-004)", async () => {
    await db.update(user).set({ role: "admin" }).where(eq(user.id, "grace"));
    await db.insert(eventType).values({ id: "et-paid", ownerUserId: "grace", title: "Paid", slug: "paid", durationMinutes: 30 });
    const start = new Date(Date.now() + 3 * 86_400_000);
    await db.insert(booking).values({
      id: "b-paid", uid: "b-paid", manageTokenHash: "h", icalUid: "b-paid@test", eventTypeId: "et-paid", organizerId: "grace", status: "accepted",
      title: "Paid with Bo", startAt: start, endAt: new Date(start.getTime() + 30 * 60_000), timeZone: "UTC", locationKind: "jitsi",
    });
    await db.insert(payment).values({
      id: "p-paid", bookingId: "b-paid", provider: "stripe", externalId: "cs_1", externalPaymentId: "pi_1", amount: 5000, currency: "EUR", status: "paid", holdUntil: new Date(), paidAt: new Date(),
    });
    const result = await users.deleteUserAction(idle, form({ userId: "grace", confirm: "grace@example.com" }));
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("payments are switched off") });
    const [grace] = await db.select().from(user).where(eq(user.id, "grace"));
    expect(grace).toMatchObject({ role: "admin", disabledAt: null });
    expect((await db.select().from(booking).where(eq(booking.id, "b-paid")))[0]).toMatchObject({ status: "accepted" });
    expect((await events()).map((e) => e.action)).not.toContain("user.deleted");
  });

  it("records an admin's two-factor reset, and the operator's from the command line as the system", async () => {
    expect(await twoFactor.resetTwoFactorAction(idle, form({ userId: "grace" }))).toMatchObject({ status: "success" });
    expect(await resetTwoFactorByEmail(db, "GRACE@example.com", TEST_ORGANIZATION)).toBe(true);
    expect(await events()).toEqual([
      expect.objectContaining({ action: "auth.two_factor_reset", ...ADA, targetId: "grace", targetLabel: "grace@example.com", data: {} }),
      expect.objectContaining({ action: "auth.two_factor_reset", actorId: null, ip: null, targetId: "grace", data: { via: "cli" } }),
    ]);
  });

  it("records the identity provider turning accounts off and on, as the system", async () => {
    await db.insert(account).values({ id: "acc", userId: "grace", accountId: "sub-grace", providerId: OIDC_PROVIDER_ID });
    await setDisabledBySubject(db, "sub-grace", true);
    await setDisabledBySubject(db, "sub-grace", true); // already off: nothing changes, nothing recorded
    await setDisabledBySubject(db, "sub-grace", false);
    expect((await events()).map((e) => [e.action, e.actorId, e.targetId, e.data])).toEqual([
      ["user.disabled", null, "grace", { via: "identity_provider" }],
      ["user.enabled", null, "grace", { via: "identity_provider" }],
    ]);
  });
});

describe("apps (ADM-010)", () => {
  it("records install, rotation and revocation, never the secret", async () => {
    const installed = await apps.installAppAction(idle, form({ name: "Mail", scopes: ["profile:read"] }));
    expect(installed).toMatchObject({ status: "success" });
    const appId = installed.appId!;
    const rotated = await apps.rotateAppSecretAction(idle, form({ appId }));
    await apps.revokeAppAction(idle, form({ appId }));
    const rows = await events();
    expect(rows.map((e) => e.action)).toEqual(["app.created", "app.rotated", "app.revoked"]);
    for (const row of rows) expect(row).toMatchObject({ ...ADA, targetType: "app", targetId: appId, targetLabel: "Mail" });
    expect(rows[0].data).toEqual({ scopes: ["profile:read"] });
    const text = JSON.stringify(rows);
    expect(text).not.toContain(installed.secret!);
    expect(text).not.toContain(rotated.secret!);
    expect(text).not.toContain((await db.select().from(app))[0].secretHash);
  });

  it("records a rename and a scope change with what they were and are, and nothing when nothing changed", async () => {
    const installed = await apps.installAppAction(idle, form({ name: "Mail", scopes: ["profile:read"] }));
    const appId = installed.appId!;
    expect(await apps.updateAppAction(idle, form({ appId, name: "  Mail Relay " }))).toMatchObject({ status: "success" });
    expect(await apps.updateAppAction(idle, form({ appId, scopes: ["bookings:read", "profile:read"] }))).toMatchObject({ status: "success" });
    // The same name and the same scopes in another order change nothing.
    expect(await apps.updateAppAction(idle, form({ appId, name: "Mail Relay" }))).toMatchObject({ status: "success" });
    expect(await apps.updateAppAction(idle, form({ appId, scopes: ["profile:read", "bookings:read"] }))).toMatchObject({ status: "success" });

    const rows = (await events()).filter((e) => e.action === "app.updated");
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject({ ...ADA, targetType: "app", targetId: appId, targetLabel: "Mail Relay" });
    expect(rows[0].data).toEqual({ keys: ["name"], name: { from: "Mail", to: "Mail Relay" } });
    expect(rows[1].data).toEqual({ keys: ["scopes"], scopes: { from: ["profile:read"], to: ["profile:read", "bookings:read"] } });
    expect(await db.select({ name: app.name, scopes: app.scopes }).from(app)).toEqual([{ name: "Mail Relay", scopes: ["profile:read", "bookings:read"] }]);
    const text = JSON.stringify(rows);
    expect(text).not.toContain(installed.secret!);
    expect(text).not.toContain((await db.select().from(app))[0].secretHash);
  });

  it("refuses a bad name, no or unknown scopes, a revoked app and a member, and records nothing", async () => {
    const installed = await apps.installAppAction(idle, form({ name: "Mail", scopes: ["profile:read"] }));
    const appId = installed.appId!;
    expect(await apps.updateAppAction(idle, form({ appId, name: "  " }))).toMatchObject({ status: "error", fieldErrors: { name: "App name is required" } });
    expect(await apps.updateAppAction(idle, form({ appId, name: "Mail\nRelay" }))).toMatchObject({ status: "error", fieldErrors: { name: "Use a single line" } });
    expect(await apps.updateAppAction(idle, form({ appId, name: "x".repeat(61) }))).toMatchObject({ status: "error", fieldErrors: { name: expect.any(String) } });
    expect(await apps.updateAppAction(idle, form({ appId, scopes: ["nope"] }))).toMatchObject({ status: "error" });
    expect(await apps.updateAppAction(idle, form({ appId }))).toMatchObject({ status: "error" });
    signedIn = "grace";
    expect(await apps.updateAppAction(idle, form({ appId, name: "Mine" }))).toMatchObject({ status: "error", message: "Only instance administrators can change these settings." });
    signedIn = "ada";
    await apps.revokeAppAction(idle, form({ appId }));
    expect(await apps.updateAppAction(idle, form({ appId, name: "Mail Relay" }))).toMatchObject({ status: "error", message: "Invalid request." });
    expect((await events()).map((e) => e.action)).toEqual(["app.created", "app.revoked"]);
    expect(await db.select({ name: app.name, scopes: app.scopes }).from(app)).toEqual([{ name: "Mail", scopes: ["profile:read"] }]);
  });
});

describe("instance settings (ADM-010)", () => {
  it("records which keys a save changed, without their values, and nothing when nothing changed", async () => {
    await instance.saveSecurityAction(idle, form({ requireTwoFactor: "on" }));
    await instance.saveSecurityAction(idle, form({ requireTwoFactor: "on" }));
    expect((await db.select().from(organizationSettings))[0].requireTwoFactor).toBe(true);
    expect(await events()).toEqual([
      expect.objectContaining({ action: "instance.settings_changed", ...ADA, targetType: "instance", data: { section: "security", keys: ["requireTwoFactor"] } }),
    ]);
  });

  it("records an image upload and its reset", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    expect(await instance.uploadAssetAction(idle, withFile(png))).toMatchObject({ status: "success" });
    await instance.resetAssetAction(idle, form({ kind: "logo" }));
    expect((await events()).map((e) => [e.action, e.actorId, e.data])).toEqual([
      ["instance.settings_changed", "ada", { section: "assets", keys: ["logo"] }],
      ["instance.settings_changed", "ada", { section: "assets", keys: ["logo"] }],
    ]);
  });

  it("refuses a member and records nothing", async () => {
    signedIn = "grace";
    expect(await instance.saveSecurityAction(idle, form({ requireTwoFactor: "on" }))).toMatchObject({ status: "error" });
    expect(await apps.installAppAction(idle, form({ name: "Mail", scopes: ["profile:read"] }))).toMatchObject({ status: "error" });
    expect(await users.setUserRoleAction(idle, form({ userId: "grace", role: "admin" }))).toMatchObject({ status: "error" });
    expect(await twoFactor.resetTwoFactorAction(idle, form({ userId: "ada" }))).toMatchObject({ status: "error" });
    expect(await events()).toEqual([]);
  });
});

function withFile(bytes: Buffer): FormData {
  const data = new FormData();
  data.append("kind", "logo");
  data.append("file", new File([new Uint8Array(bytes)], "logo.png", { type: "image/png" }));
  return data;
}
