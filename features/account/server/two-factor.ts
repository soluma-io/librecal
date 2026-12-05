import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { instanceSettings, user } from "@/db/schema";
import type { Auth } from "@/lib/auth/auth";

/**
 * Thin wrappers over Better Auth's two-factor endpoints. They act on the session in `headers`,
 * so a caller can only ever change its own two-factor; a wrong password or a missing session
 * makes the plugin throw an APIError.
 */

export async function startTwoFactorSetup(auth: Auth, headers: Headers, password: string): Promise<{ totpUri: string; backupCodes: string[] }> {
  const res = await auth.api.enableTwoFactor({ headers, body: { password, method: "totp" } });
  if (res.method !== "totp") throw new Error("Unexpected two-factor method");
  return { totpUri: res.totpURI, backupCodes: res.backupCodes };
}

/** Confirms setup with a first code from the authenticator app; two-factor is on from then. */
export async function confirmTwoFactor(auth: Auth, headers: Headers, code: string): Promise<void> {
  await auth.api.verifyTOTP({ headers, body: { code } });
}

export async function disableTwoFactor(auth: Auth, headers: Headers, password: string): Promise<void> {
  await auth.api.disableTwoFactor({ headers, body: { password } });
}

/** True when the instance requires two-factor and this user has not set it up. */
export async function mustSetUpTwoFactor(db: Database, userId: string): Promise<boolean> {
  const [[settings], [row]] = await Promise.all([
    db.select({ required: instanceSettings.requireTwoFactor }).from(instanceSettings).where(eq(instanceSettings.id, 1)),
    db.select({ enabled: user.twoFactorEnabled }).from(user).where(eq(user.id, userId)),
  ]);
  return Boolean(settings?.required && row && !row.enabled);
}
