"use server";

import { getIP, isAPIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { type ActionState, fieldErrors } from "@/lib/actions";
import { auditActorFromSession } from "@/lib/auth/impersonation-policy";
import { getAuth } from "@/lib/auth/server";
import { getSession, requireAdminAction, requireUser } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { consentInput, startInput } from "../schemas";
import { memberPageHref } from "../links";
import { changeImpersonationConsent } from "./service";

/** Better Auth's refusals of a start, in our words (the endpoint checks everything again). */
const START_REFUSALS: Record<string, string> = {
  NOT_ADMIN: "Only instance administrators can sign in as a member.",
  TWO_FACTOR_PENDING: "Set up two-factor sign-in first.",
  NOT_FOUND: "This account no longer exists.",
  SELF: "You can't sign in as yourself.",
  TARGET_ADMIN: "Administrators can't be signed in as.",
  TARGET_DISABLED: "This account is disabled.",
  NO_CONSENT: "This member hasn't allowed administrators to sign in as them.",
  WRITE_NOT_ALLOWED: "This member allows viewing only.",
};

/**
 * Settings > Security: the member's consent (ADM-016). Account security, so never by an admin
 * signed in as them. Lowering it ends any running impersonation of them at once.
 */
export async function saveImpersonationConsentAction(consent: unknown): Promise<ActionState> {
  const me = await requireUser({ access: "account" });
  const parsed = consentInput.safeParse(consent);
  if (!parsed.success) return { status: "error", message: "Choose whether admins may sign in as you." };
  const session = await getSession();
  const requestHeaders = await headers();
  const actor = session ? auditActorFromSession(session) : { id: me.id };
  const result = await changeImpersonationConsent(getDb(), {
    actor,
    to: parsed.data,
    meta: { ip: getIP(requestHeaders, (await getAuth()).options), userAgent: requestHeaders.get("user-agent") },
  });
  if (result.ended > 0) logger.info("impersonation.ended_by_consent", { userId: me.id, sessions: result.ended });
  revalidatePath("/settings");
  return { status: "success", message: "Saved." };
}

/**
 * Administration > Users > a member > "Sign in as": starts an impersonated session and opens the
 * member's Home. The Better Auth endpoint checks the admin, the member and the consent again.
 */
export async function startImpersonationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return { status: "error", message: START_REFUSALS.NOT_ADMIN };
  const parsed = startInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const { userId, mode, reason } = parsed.data;
  try {
    await (await getAuth()).api.startImpersonation({ headers: await headers(), body: { userId, write: mode === "write", reason } });
  } catch (error) {
    if (!isAPIError(error)) throw error;
    const code = (error.body as { code?: string } | undefined)?.code;
    return { status: "error", message: (code && START_REFUSALS[code]) || "That didn't work. Please try again." };
  }
  logger.info("impersonation.started", { actorId: admin.id, targetId: userId, mode });
  redirect("/home");
}

/** The banner's Stop: back to the admin's own session, on the member's page (or to sign-in). */
export async function stopImpersonationAction(): Promise<void> {
  let destination = "/login";
  try {
    const result = await (await getAuth()).api.stopImpersonation({ headers: await headers() });
    if (result.restored) destination = result.userId ? memberPageHref(result.userId) : "/home";
  } catch (error) {
    if (!isAPIError(error)) throw error;
  }
  redirect(destination);
}
