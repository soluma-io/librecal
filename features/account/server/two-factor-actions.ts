"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { getDb } from "@/db/client";
import { user } from "@/db/schema";
import type { ActionState } from "@/lib/actions";
import { fieldErrors } from "@/lib/actions";
import { getAuth } from "@/lib/auth/server";
import { requireAdminAction, requireSignedIn } from "@/lib/auth/session";
import { requestAuditSource } from "@/features/audit/server/request";
import { logger } from "@/lib/logger";
import { isAPIError } from "better-auth/api";
import { confirmTwoFactor, disableTwoFactor, hasPassword, regenerateBackupCodes, resetTwoFactor, startTwoFactorSetup } from "./two-factor";

// English on the wire like every action; cataloged in `twoFactor.server` and translated by useServerText.

export type TwoFactorSetupState = ActionState & { totpUri?: string; backupCodes?: string[] };
export type BackupCodesState = ActionState & { backupCodes?: string[] };

const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
const passwordField = z.string().min(1, "Enter your password");

/** Better Auth's two-factor error codes, in our words. */
const FAILURES: Record<string, string> = {
  INVALID_PASSWORD: "That password isn't right.",
  INVALID_CODE: "That code isn't right. Enter the current code from your app.",
  TOTP_ALREADY_ENABLED: "Two-factor sign-in is already on.",
  TWO_FACTOR_NOT_ENABLED: "Two-factor sign-in isn't on.",
  TOTP_NOT_ENABLED: "Two-factor sign-in isn't on.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many wrong codes. Try again in a few minutes.",
};

const failure = (error: unknown): ActionState => {
  if (!isAPIError(error)) return { status: "error", message: "Something went wrong. Please try again." };
  const code = (error.body as { code?: string } | undefined)?.code;
  return { status: "error", message: (code && FAILURES[code]) || "That didn't work. Please try again." };
};

/**
 * The password, for an account that has one; a member who signs in only by email link or a
 * provider has none to give, and the plugin then asks for the session alone.
 */
async function passwordFrom(userId: string, formData: FormData): Promise<{ ok: true; password: string | undefined } | { ok: false; state: ActionState }> {
  if (!(await hasPassword(getDb(), userId))) return { ok: true, password: undefined };
  const parsed = z.object({ password: passwordField }).safeParse({ password: formData.get("password") ?? "" });
  if (!parsed.success) return { ok: false, state: { status: "error", fieldErrors: fieldErrors(parsed.error) } };
  return { ok: true, password: parsed.data.password };
}

// These use requireSignedIn, not requireUser: a member the instance holds back until they set up
// two-factor must be able to do exactly this. An administrator signed in as the member (ADM-016)
// never may ("account" access).

export async function startTwoFactorSetupAction(_prev: TwoFactorSetupState, formData: FormData): Promise<TwoFactorSetupState> {
  const me = await requireSignedIn({ access: "account" });
  const password = await passwordFrom(me.id, formData);
  if (!password.ok) return password.state;
  try {
    const setup = await startTwoFactorSetup(await getAuth(), await headers(), password.password);
    return { status: "success", ...setup };
  } catch (error) {
    return failure(error);
  }
}

export async function confirmTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireSignedIn({ access: "account" });
  const parsed = codeSchema.safeParse({ code: formData.get("code") ?? "" });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error) };
  try {
    await confirmTwoFactor(await getAuth(), await headers(), parsed.data.code);
  } catch (error) {
    return failure(error);
  }
  logger.info("account.two_factor_enabled", { userId: me.id });
  return { status: "success", message: "Two-factor sign-in is on." };
}

export async function disableTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireSignedIn({ access: "account" });
  const password = await passwordFrom(me.id, formData);
  if (!password.ok) return password.state;
  try {
    await disableTwoFactor(await getAuth(), await headers(), password.password);
  } catch (error) {
    return failure(error);
  }
  logger.info("account.two_factor_disabled", { userId: me.id });
  revalidatePath("/", "layout");
  return { status: "success", message: "Two-factor sign-in is off." };
}

export async function regenerateBackupCodesAction(_prev: BackupCodesState, formData: FormData): Promise<BackupCodesState> {
  const me = await requireSignedIn({ access: "account" });
  const password = await passwordFrom(me.id, formData);
  if (!password.ok) return password.state;
  try {
    const backupCodes = await regenerateBackupCodes(await getAuth(), await headers(), password.password);
    logger.info("account.backup_codes_regenerated", { userId: me.id });
    return { status: "success", message: "New backup codes made.", backupCodes };
  } catch (error) {
    return failure(error);
  }
}

const resetInput = z.object({ userId: z.string().min(1).max(100) });

/** Administration > Users > a member > Security: for a member who lost their authenticator and codes. */
export async function resetTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return { status: "error", message: "Only instance administrators can reset two-factor sign-in." };
  const parsed = resetInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const target = parsed.data.userId;
  // Your own goes through Settings, which asks for your password.
  if (target === admin.id) return { status: "error", message: "Turn your own two-factor off in Settings, Security." };
  const db = getDb();
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, target));
  if (!row) return { status: "error", message: "This account no longer exists." };
  await resetTwoFactor(db, target, await requestAuditSource(admin));
  logger.info("admin.user_updated", { action: "reset_two_factor", targetId: target, actorId: admin.id });
  revalidatePath("/settings", "layout");
  return { status: "success", message: "Two-factor sign-in reset. They are signed out everywhere." };
}
