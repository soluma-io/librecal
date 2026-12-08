import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentSettings } from "@/db/schema";
import { paymentsAvailable, paymentSettingsView } from "@/features/payments/server/config";
import { idle } from "@/lib/actions";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { testDatabase } from "./helpers";
import { world } from "./team-fixtures";

/** Settings > Payments (PAY-001): an administrator saves and removes the instance's Stripe keys. */

const { db, close } = testDatabase();
afterAll(async () => {
  // The row is a singleton the other suites don't reset.
  await db.delete(paymentSettings);
  await close();
});

const state = vi.hoisted(() => ({ admin: "ada" as string | null, env: {} as Record<string, string | undefined> }));
const KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: () => db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth/session", () => ({ requireAdminAction: async () => (state.admin ? { id: state.admin, role: "admin" } : null) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_URL: "https://cal.test", ENCRYPTION_KEY: KEY, ...state.env }) }));

const { disconnectPaymentsAction, savePaymentKeysAction } = await import("@/features/payments/server/actions");

const cipher = cipherFromEnv({ ENCRYPTION_KEY: KEY });
const payload = (values: object) => {
  const data = new FormData();
  data.set("payload", JSON.stringify(values));
  return data;
};
const keys = { secretKey: "sk_test_51Hsecretvalue1234", webhookSecret: "whsec_signingsecret5678" };

beforeEach(async () => {
  await world(db);
  await db.delete(paymentSettings);
  state.admin = "ada";
  state.env = {};
});

describe("Stripe keys under Settings > Payments", () => {
  it("seals and saves valid keys, answers without them, and shows only their ends", async () => {
    const result = await savePaymentKeysAction(idle, payload(keys));
    expect(result).toEqual({ status: "success", message: "Stripe is connected." });
    expect(JSON.stringify(result)).not.toContain("sk_test");
    const [row] = await db.select().from(paymentSettings);
    expect(row.secretKeySealed).not.toContain("sk_test");
    expect(row.updatedBy).toBe("ada");
    expect(await paymentsAvailable(db, {})).toBe(true);
    expect(await paymentSettingsView(db, {}, cipher)).toEqual({ source: "settings", mode: "test", secretKeyHint: "…1234", webhookSecretHint: "…5678" });
  });

  it("refuses keys of the wrong shape, field by field, and saves nothing", async () => {
    const result = await savePaymentKeysAction(idle, payload({ secretKey: "pk_test_abc", webhookSecret: "sk_test_abc" }));
    expect(result.status).toBe("error");
    expect(result.fieldErrors).toEqual({
      secretKey: "Enter a Stripe secret key (sk_…) or restricted key (rk_…)",
      webhookSecret: "Enter the webhook signing secret (whsec_…)",
    });
    expect(await db.select().from(paymentSettings)).toEqual([]);
  });

  it("disconnects: the keys are gone and payments are no longer available", async () => {
    await savePaymentKeysAction(idle, payload(keys));
    expect(await disconnectPaymentsAction()).toEqual({ status: "success", message: "Stripe is disconnected." });
    expect(await paymentsAvailable(db, {})).toBe(false);
    expect((await paymentSettingsView(db, {}, cipher)).source).toBeNull();
  });

  it("lets only administrators change anything, and leaves keys from the environment alone", async () => {
    state.admin = null;
    expect((await savePaymentKeysAction(idle, payload(keys))).status).toBe("error");
    expect((await disconnectPaymentsAction()).status).toBe("error");
    expect(await db.select().from(paymentSettings)).toEqual([]);

    state.admin = "ada";
    state.env = { STRIPE_SECRET_KEY: "sk_live_fromenv", STRIPE_WEBHOOK_SECRET: "whsec_fromenv" };
    expect(await savePaymentKeysAction(idle, payload(keys))).toEqual({ status: "error", message: "The Stripe keys are set in the server environment. Change them there." });
    expect(await db.select().from(paymentSettings)).toEqual([]);
  });
});
