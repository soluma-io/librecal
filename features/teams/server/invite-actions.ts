"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { MAX_CSV_BYTES } from "../invites";
import { TeamError } from "./access";
import { createInviteLink, importInvitesCsv, joinByLink, revokeInviteLink } from "./invites";

/** TEAM-019 server actions. Authentication here; roles are checked in the services. */

const teamPath = (teamId: string) => `/teams/${teamId}`;

const MESSAGES: Record<TeamError["code"], string> = {
  NOT_FOUND: "This team or item no longer exists.",
  FORBIDDEN: "Your role in this team doesn't allow that.",
  SLUG_TAKEN: "This URL is already taken.",
  LAST_OWNER: "A team needs at least one owner.",
  ALREADY_MEMBER: "You are already a member of this team.",
  INVITATION_NOT_FOUND: "This invite link is no longer valid.",
  MEMBER_NOT_FOUND: "This person is no longer a member.",
  NOT_A_HOST: "Hosts must be members of the team.",
  EMAIL_NOT_VERIFIED: "Verify your email address first.",
  RATE_LIMITED: "Too many attempts. Please wait a while and try again.",
};

async function guard<T extends ActionState>(fn: () => Promise<T>): Promise<T | ActionState> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof TeamError) return { status: "error", message: MESSAGES[error.code] };
    throw error;
  }
}

const linkSchema = z.object({
  role: z.enum(["member", "admin"]),
  expiresInDays: z.coerce.number().int().min(1).max(30),
  maxUses: z.number().int().min(1).max(1000).nullable(),
});

export async function importInvitesCsvAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose a CSV file to upload." };
  if (file.size > MAX_CSV_BYTES) return { status: "error", message: "The file is larger than 64 KB." };
  const text = await file.text();
  const state = await guard(async (): Promise<ActionState> => {
    const { invited, failed } = await importInvitesCsv(getDb(), user.id, teamId, text, Date.now());
    const env = getEnv();
    const cipher = cipherFromEnv(env);
    for (const invite of invited) {
      const email = sealEmail(cipher, {
        to: invite.email,
        template: "team-invitation",
        props: {
          teamName: invite.teamName,
          inviterName: invite.inviterName,
          role: invite.role,
          url: `${env.APP_URL}/teams`,
          // OIDC_ONLY: invited people join through the identity provider, not an email link.
          ...(env.OIDC_ONLY && env.oidc && { signInWith: env.oidc.name }),
        },
      });
      await enqueue("emailSend", email);
    }
    const sent = `${invited.length} ${invited.length === 1 ? "invitation" : "invitations"} sent.`;
    if (!failed.length) return { status: "success", message: sent };
    const detail = failed
      .slice(0, 5)
      .map((f) => (f.line ? `line ${f.line}: ${f.message}` : f.message))
      .join(" ");
    return { status: invited.length ? "success" : "error", message: `${sent} ${failed.length} could not be sent. ${detail}` };
  });
  revalidatePath(teamPath(teamId));
  return state;
}

export async function createInviteLinkAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, linkSchema);
  if (!parsed.ok) return parsed.state;
  const state = await guard(async (): Promise<ActionState> => {
    await createInviteLink(getDb(), cipherFromEnv(getEnv()), user.id, teamId, parsed.data, Date.now());
    return { status: "success", message: "Invite link created." };
  });
  revalidatePath(teamPath(teamId));
  return state;
}

export async function revokeInviteLinkAction(teamId: string, linkId: string): Promise<void> {
  const user = await requireUser();
  await guard(async () => {
    await revokeInviteLink(getDb(), user.id, teamId, linkId);
    return { status: "idle" } as ActionState;
  });
  revalidatePath(teamPath(teamId));
}

export async function joinByLinkAction(token: string): Promise<ActionState & { teamId?: string }> {
  const user = await requireUser();
  return guard(async () => {
    const { teamId } = await joinByLink(getDb(), { id: user.id, emailVerified: user.emailVerified }, token, Date.now());
    revalidatePath("/teams");
    return { status: "success", message: "You joined the team.", teamId } as ActionState & { teamId?: string };
  });
}
