"use server";

import { headers } from "next/headers";
import { z } from "zod";
import type { ActionState } from "@/lib/actions";
import { fieldErrors } from "@/lib/actions";
import { getAuth } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { isAPIError } from "better-auth/api";
import { confirmTwoFactor, disableTwoFactor, startTwoFactorSetup } from "./two-factor";

export type TwoFactorSetupState = ActionState & { totpUri?: string; backupCodes?: string[] };

const passwordSchema = z.object({ password: z.string().min(1, "Enter your password") });
const codeSchema = z.object({ code: z.string().trim().min(6, "Enter the 6-digit code").max(8) });

const failure = (error: unknown): ActionState =>
  isAPIError(error)
    ? { status: "error", message: error.message || "That didn't work. Please try again." }
    : { status: "error", message: "Something went wrong. Please try again." };

export async function startTwoFactorSetupAction(_prev: TwoFactorSetupState, formData: FormData): Promise<TwoFactorSetupState> {
  await requireUser();
  const parsed = passwordSchema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error) };
  try {
    const setup = await startTwoFactorSetup(getAuth(), await headers(), parsed.data.password);
    return { status: "success", ...setup };
  } catch (error) {
    return failure(error);
  }
}

export async function confirmTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = codeSchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error) };
  try {
    await confirmTwoFactor(getAuth(), await headers(), parsed.data.code);
    return { status: "success", message: "Two-factor sign-in is on." };
  } catch (error) {
    return failure(error);
  }
}

export async function disableTwoFactorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = passwordSchema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error) };
  try {
    await disableTwoFactor(getAuth(), await headers(), parsed.data.password);
    return { status: "success", message: "Two-factor sign-in is off." };
  } catch (error) {
    return failure(error);
  }
}
