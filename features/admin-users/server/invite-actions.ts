"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { requestAuditSource } from "@/features/audit/server/request";
import { type ActionState, parsePayload } from "@/lib/actions";
import { hitAccountLimit } from "@/lib/auth/lockout";
import { requireAdminAction } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { organizationEnv } from "@/features/instance/server/service";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";
import { inviteUsersSchema } from "../schemas";
import { INSTANCE_INVITE_LIMIT, instanceInvitationEmail, inviteToInstance, renewInstanceInvitation, revokeInstanceInvitation } from "./invitations";
import { organizationAppUrl } from "@/lib/tenant/origin";

const USERS_PATH = "/settings/users";

const FORBIDDEN: ActionState = { status: "error", message: "Only admins can invite people." };
const RATE_LIMITED: ActionState = { status: "error", message: "Too many invitations sent. Try again in an hour." };
const GONE: ActionState = { status: "error", message: "This invitation is no longer pending." };

const invitationId = z.object({ invitationId: z.string().min(1).max(100) });

const overLimit = (actorId: string) => hitAccountLimit(getDb(), { key: `instance-invite:${actorId}`, ...INSTANCE_INVITE_LIMIT });

/**
 * Settings > Users > Invite: invites every address with the picked role and emails each a link to
 * sign in, which creates the account. Admins only, checked here. Refused for all when any address
 * already has an account. Sent, the sheet closes onto the list, where the invitations now show.
 */
export async function inviteUsersAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = parsePayload(formData, inviteUsersSchema);
  if (!parsed.ok) return parsed.state;
  const db = getDb();
  if (await overLimit(admin.id)) return RATE_LIMITED;
  const result = await inviteToInstance(db, admin.id, parsed.data, Date.now(), await requestAuditSource(admin));
  if (!result.ok) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: { emails: `Already has an account: ${result.registered.slice(0, 5).join(", ")}` },
    };
  }
  // The organization's OIDC-only choice decides what the email says.
  const env = await organizationEnv(db, getEnv());
  const cipher = cipherFromEnv(env);
  const appUrl = await organizationAppUrl();
  for (const { email } of result.invitations) {
    await enqueue("emailSend", sealEmail(cipher, instanceInvitationEmail({ ...env, appUrl }, { inviterName: result.inviterName, role: parsed.data.role }, email)));
  }
  logger.info("admin.users_invited", { actorId: admin.id, count: result.invitations.length, role: parsed.data.role });
  revalidatePath(USERS_PATH);
  redirect(USERS_PATH);
}

/** A pending invitation's ⋮ > Resend: another 14 days, and the email again. */
export async function resendInvitationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = invitationId.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  if (await overLimit(admin.id)) return RATE_LIMITED;
  const renewed = await renewInstanceInvitation(getDb(), admin.id, parsed.data.invitationId, Date.now(), await requestAuditSource(admin));
  revalidatePath(USERS_PATH);
  if (!renewed) return GONE;
  const env = await organizationEnv(getDb(), getEnv());
  await enqueue("emailSend", sealEmail(cipherFromEnv(env), instanceInvitationEmail({ ...env, appUrl: await organizationAppUrl() }, renewed, renewed.email)));
  logger.info("admin.invitation_resent", { actorId: admin.id, invitationId: parsed.data.invitationId });
  return { status: "success", message: `Invitation sent again to ${renewed.email}.` };
}

/** A pending invitation's ⋮ > Revoke: the address can no longer sign up through it. */
export async function revokeInvitationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = invitationId.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const revoked = await revokeInstanceInvitation(getDb(), parsed.data.invitationId, await requestAuditSource(admin));
  revalidatePath(USERS_PATH);
  if (!revoked) return GONE;
  logger.info("admin.invitation_revoked", { actorId: admin.id, invitationId: parsed.data.invitationId });
  return { status: "success", message: "Invitation revoked." };
}
