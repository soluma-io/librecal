"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { requestAuditSource } from "@/features/audit/server/request";
import { teamFormSchema } from "@/features/teams/schemas";
import { TeamError } from "@/features/teams/server/access";
import { createTeam } from "@/features/teams/server/service";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { logger } from "@/lib/logger";

const FORBIDDEN: ActionState = { status: "error", message: "Only administrators can create teams." };

const REFUSALS: Partial<Record<TeamError["code"], ActionState>> = {
  SLUG_TAKEN: { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { slug: "This URL is already taken" } },
  EMAIL_NOT_VERIFIED: { status: "error", message: "Verify your email address first." },
};

/** New team: a name, its URL, and Private (off unless picked). Logo, colour and limits are set on the team's page. */
const newTeamSchema = teamFormSchema.pick({ name: true, slug: true }).extend({ isPrivate: z.boolean().default(false) });

/**
 * Administration / Teams > New team. Admins only, checked here on the server. The team starts with
 * nobody in it; the admin adds its members and managers on the team's page, where this goes next.
 */
export async function createTeamAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await requireAdminAction();
  if (!admin) return FORBIDDEN;
  const parsed = parsePayload(formData, newTeamSchema);
  if (!parsed.ok) return parsed.state;
  let id: string;
  try {
    id = await createTeam(getDb(), admin.id, { ...parsed.data, logoUrl: null, brandColor: null }, await requestAuditSource(admin));
  } catch (error) {
    const refusal = error instanceof TeamError ? REFUSALS[error.code] : undefined;
    if (refusal) return refusal;
    throw error;
  }
  logger.info("admin.team_created", { teamId: id, actorId: admin.id });
  revalidatePath("/admin/teams");
  redirect(`/teams/${id}`);
}
