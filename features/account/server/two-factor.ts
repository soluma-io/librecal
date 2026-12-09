import { and, eq, isNotNull, like, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { account, session, twoFactor, user, verification } from "@/db/schema";
import { recordAudit } from "@/features/audit/server/record";
import { type AuditSource, sourceFields } from "@/features/audit/server/source";
import { getInstanceSettings } from "@/features/instance/server/service";
import type { Auth } from "@/lib/auth/auth";
import { needsTwoFactorSetup } from "../two-factor-policy";

/**
 * Thin wrappers over Better Auth's two-factor endpoints. They act on the session in `headers`,
 * so a caller can only ever change its own two-factor; a wrong password or a missing session
 * makes the plugin throw an APIError. A member without a password (email link or a provider)
 * passes none: the plugin then asks for the session only (`allowPasswordless`).
 */

export async function startTwoFactorSetup(auth: Auth, headers: Headers, password: string | undefined): Promise<{ totpUri: string; backupCodes: string[] }> {
  const res = await auth.api.enableTwoFactor({ headers, body: { password, method: "totp" } });
  if (res.method !== "totp") throw new Error("Unexpected two-factor method");
  return { totpUri: res.totpURI, backupCodes: res.backupCodes };
}

/** Confirms setup with a first code from the authenticator app; two-factor is on from then. */
export async function confirmTwoFactor(auth: Auth, headers: Headers, code: string): Promise<void> {
  await auth.api.verifyTOTP({ headers, body: { code } });
}

export async function disableTwoFactor(auth: Auth, headers: Headers, password: string | undefined): Promise<void> {
  await auth.api.disableTwoFactor({ headers, body: { password } });
}

/** New backup codes; the old ones stop working. */
export async function regenerateBackupCodes(auth: Auth, headers: Headers, password: string | undefined): Promise<string[]> {
  const res = await auth.api.generateBackupCodes({ headers, body: { password } });
  return res.backupCodes;
}

/** Whether the account can sign in with a password, so the two-factor forms know to ask for it. */
export async function hasPassword(db: Database, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential"), isNotNull(account.password)));
  return Boolean(row);
}

/**
 * True when the instance requires two-factor and this signed-in member has not set it up. The
 * session's user is re-read on every request, so its `twoFactorEnabled` is current.
 */
export async function mustSetUpTwoFactor(
  db: Database,
  member: { twoFactorEnabled?: boolean | null },
  { oidcOnly = false }: { oidcOnly?: boolean } = {},
): Promise<boolean> {
  if (member.twoFactorEnabled) return false;
  const { requireTwoFactor } = await getInstanceSettings(db);
  return needsTwoFactorSetup({ required: requireTwoFactor, enabled: false, oidcOnly });
}

/**
 * An administrator's reset for a member who lost their authenticator and backup codes: two-factor
 * off, the secret and codes and any remembered devices gone, and every session ended, so the next
 * sign-in is with the password alone (and, where the instance requires it, straight to setup).
 * Better Auth has no endpoint that acts on another user's two-factor, so this writes the plugin's
 * own rows directly, in one transaction.
 */
export async function resetTwoFactor(db: Database, userId: string, source?: AuditSource, data?: Record<string, unknown>): Promise<void> {
  await db.transaction(async (tx) => {
    const [target] = await tx.update(user).set({ twoFactorEnabled: false, updatedAt: new Date() }).where(eq(user.id, userId)).returning({ email: user.email });
    await tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
    await tx.delete(verification).where(and(like(verification.identifier, "trust-device-%"), eq(verification.value, userId)));
    await tx.delete(session).where(eq(session.userId, userId));
    // ADM-010: in the same transaction, so the reset and its record commit together.
    if (target) {
      await recordAudit(tx, { action: "auth.two_factor_reset", ...sourceFields(source), target: { type: "user", id: userId, label: target.email }, ...(data && { data }) });
    }
  });
}

/**
 * The operator's reset (`node cli.js reset-two-factor <email>`), for an administrator who lost
 * their authenticator and codes when no other administrator can reset it for them. Same effect
 * as resetTwoFactor. False when no account has that email.
 */
/** `organizationId`: the account's organization, for a connection row-level security does not limit (the CLI's). */
export async function resetTwoFactorByEmail(db: Database, email: string, organizationId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.organizationId, organizationId), eq(sql`lower(${user.email})`, email.trim().toLowerCase())));
  if (!row) return false;
  await resetTwoFactor(db, row.id, { actor: null }, { via: "cli" });
  return true;
}
