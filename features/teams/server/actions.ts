"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fromDrizzle } from "pg-boss";
import { getDb, type Tx } from "@/db/client";
import { user as userTable } from "@/db/schema";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { eventTypeFormSchema } from "@/features/event-types/schemas";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";
import { z } from "zod";
import { periodLimitsSchema } from "@/features/settings/schemas";
import { hostsSchema, managedSchema, removeMemberSchema, roleChangeSchema, SCHEDULING_TYPES, type SchedulingType, teamFormSchema } from "../schemas";
import { TeamError } from "./access";
import { isAdmin, sessionActor } from "./actor";
import { createTeamEventType, type TakenOver, deleteTeamEventType, setHosts, setManaged, setTeamEventTypeEnabled, updateTeamEventType } from "./event-types";
import { invitationEmail } from "./invitation-email";
import { removeMember } from "./removal";
import { acceptInvitation, addMember, cancelInvitation, changeRole, createTeam, declineInvitation, deleteTeam, inviteMember, setManager, updateTeam, updateTeamLimits } from "./service";

/** Team server actions (TEAM-001…008). Authentication here; who may do what is checked in the services. */

const FAILED = "Please fix the highlighted fields.";

const MESSAGES: Record<TeamError["code"], ActionState> = {
  NOT_FOUND: { status: "error", message: "This team or item no longer exists." },
  FORBIDDEN: { status: "error", message: "Your role in this team doesn't allow that." },
  SLUG_TAKEN: { status: "error", message: FAILED, fieldErrors: { slug: "This URL is already taken" } },
  LAST_OWNER: { status: "error", message: "Your role in this team doesn't allow that." },
  ALREADY_MEMBER: { status: "error", message: FAILED, fieldErrors: { email: "Already a member of this team", userId: "Already a member of this team" } },
  INVITATION_NOT_FOUND: { status: "error", message: "This invitation is no longer valid." },
  MEMBER_NOT_FOUND: { status: "error", message: "This person is no longer a member." },
  NOT_A_HOST: { status: "error", message: "Hosts must be members of the team." },
  EMAIL_NOT_VERIFIED: { status: "error", message: "Verify your email address first." },
  RATE_LIMITED: { status: "error", message: "Too many invitations. Please wait a while, or cancel pending ones first." },
};

const message = (error: TeamError): ActionState => {
  if (error.code === "FORBIDDEN" && error.detail === "has_upcoming_bookings") {
    return { status: "error", message: "There are upcoming bookings. Turn it off instead, or cancel those bookings first." };
  }
  return MESSAGES[error.code];
};

async function run(fn: () => Promise<void>, success?: string): Promise<ActionState> {
  try {
    await fn();
    return success ? { status: "success", message: success } : { status: "idle" };
  } catch (error) {
    if (error instanceof TeamError) return message(error);
    throw error;
  }
}

const teamPath = (teamId: string) => `/teams/${teamId}`;

const inviteInput = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email").max(254) });
const addMemberInput = z.object({ userId: z.string().min(1).max(64), isManager: z.boolean().default(false) });
const managerInput = z.object({ userId: z.string().min(1).max(64), isManager: z.boolean() });
const limitsInput = z.object({ bookingLimits: periodLimitsSchema, durationLimits: periodLimitsSchema });

// ---------------------------------------------------------------------------- teams

/** Admins only: teams are part of how the organization is set up. */
export async function createTeamAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, teamFormSchema);
  if (!parsed.ok) return parsed.state;
  const actor = sessionActor(user);
  if (!isAdmin(actor)) return MESSAGES.FORBIDDEN;
  let id = "";
  const state = await run(async () => {
    id = await createTeam(getDb(), actor.id, parsed.data);
  });
  if (state.status === "error") return state;
  redirect(teamPath(id));
}

export async function updateTeamAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, teamFormSchema);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => updateTeam(getDb(), sessionActor(user), teamId, parsed.data), "Team saved.");
  invalidatePublicContext();
  revalidatePath(teamPath(teamId));
  return state;
}

/** TEAM-017: the per-host limits, for the team's admins and managers. */
export async function saveTeamLimitsAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, limitsInput);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => updateTeamLimits(getDb(), sessionActor(user), teamId, parsed.data), "Saved.");
  invalidatePublicContext();
  revalidatePath(teamPath(teamId));
  return state;
}

export async function deleteTeamAction(teamId: string, _prev: ActionState): Promise<ActionState> {
  const user = await requireUser();
  const state = await run(() => deleteTeam(getDb(), sessionActor(user), teamId, Date.now()));
  if (state.status === "error") return state;
  invalidatePublicContext();
  redirect("/admin/teams");
}

// ---------------------------------------------------------------------------- members

export async function inviteMemberAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, inviteInput);
  if (!parsed.ok) return parsed.state;
  const state = await run(async () => {
    const invite = await inviteMember(getDb(), sessionActor(user), teamId, parsed.data, Date.now());
    const env = getEnv();
    await enqueue("emailSend", sealEmail(cipherFromEnv(env), invitationEmail(env, invite, parsed.data.email)));
  }, `Invitation sent to ${parsed.data.email}.`);
  revalidatePath(teamPath(teamId));
  return state;
}

export async function cancelInvitationAction(teamId: string, invitationId: string): Promise<void> {
  const user = await requireUser();
  await run(() => cancelInvitation(getDb(), sessionActor(user), teamId, invitationId));
  revalidatePath(teamPath(teamId));
}

export async function respondToInvitationAction(invitationId: string, accept: boolean, _prev: ActionState): Promise<ActionState> {
  const user = await requireUser();
  const invitee = { id: user.id, email: user.email, emailVerified: user.emailVerified };
  const state = await run(async () => {
    if (accept) await acceptInvitation(getDb(), invitee, invitationId, Date.now());
    else await declineInvitation(getDb(), invitee, invitationId, Date.now());
  });
  if (state.status === "error") return state;
  // A team member does not open the team's page (only its admins and managers do): stay where they are.
  revalidatePath("/", "layout");
  return { status: "success", message: accept ? "You joined the team." : "Invitation declined." };
}

/** Admins add an existing account to the team; it joins at once. */
export async function addMemberAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, addMemberInput);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => addMember(getDb(), sessionActor(user), teamId, parsed.data.userId, { isManager: parsed.data.isManager }), "Saved.");
  invalidatePublicContext();
  revalidatePath(teamPath(teamId));
  return state;
}

/** Admins mark a team member as a manager of the team, or not (themselves included). */
export async function setManagerAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, managerInput);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => setManager(getDb(), sessionActor(user), teamId, parsed.data.userId, parsed.data.isManager), "Saved.");
  revalidatePath(teamPath(teamId));
  return state;
}

/** The old role menu of the team page, until it shows the manager flag: "member" unmarks, any other role marks a manager. */
export async function changeRoleAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, roleChangeSchema);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => changeRole(getDb(), sessionActor(user), teamId, parsed.data.userId, parsed.data.role), "Saved.");
  revalidatePath(teamPath(teamId));
  return state;
}

/** Follow-ups run in the removal transaction: emails and calendar moves through the booking job. */
const bookingJob = (event: "cancelled" | "reassigned") => async (tx: Tx, row: { id: string }, previousOrganizerId?: string) => {
  await enqueue("bookingProcess", { bookingId: row.id, event, ...(previousOrganizerId && { previousOrganizerId }) }, { db: fromDrizzle(tx, sql) });
};

export async function removeMemberAction(teamId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, removeMemberSchema);
  if (!parsed.ok) return parsed.state;
  let summary = "";
  const state = await run(async () => {
    const result = await removeMember(
      getDb(),
      { actorId: sessionActor(user), teamId, userId: parsed.data.userId, futureBookings: parsed.data.futureBookings, now: Date.now() },
      { onCancelled: bookingJob("cancelled"), onReassigned: bookingJob("reassigned") },
    );
    logger.info("team.member_removed", { teamId, ...result });
    summary = `Removed. ${result.reassigned} booking(s) reassigned, ${result.cancelled} cancelled.`;
  });
  if (state.status === "error") return state;
  invalidatePublicContext();
  revalidatePath(teamPath(teamId));
  return { status: "success", message: summary };
}

// ---------------------------------------------------------------------------- team event types

export async function createTeamEventTypeAction(teamId: string, type: SchedulingType, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!SCHEDULING_TYPES.includes(type)) return { status: "error", message: "Unknown event type kind." };
  const parsed = parsePayload(formData, eventTypeFormSchema);
  if (!parsed.ok) return parsed.state;
  let id = "";
  const state = await run(async () => {
    id = await createTeamEventType(getDb(), sessionActor(user), teamId, type, parsed.data);
  });
  if (state.status === "error") return state;
  invalidatePublicContext();
  redirect(`${teamPath(teamId)}/event-types/${id}`);
}

export async function saveTeamEventTypeAction(teamId: string, id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, eventTypeFormSchema);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => updateTeamEventType(getDb(), sessionActor(user), teamId, id, parsed.data), "Saved.");
  invalidatePublicContext();
  revalidatePath(`${teamPath(teamId)}/event-types/${id}`);
  return state;
}

export async function toggleTeamEventTypeAction(teamId: string, id: string, enabled: boolean): Promise<ActionState> {
  const user = await requireUser();
  const state = await run(() => setTeamEventTypeEnabled(getDb(), sessionActor(user), teamId, id, enabled));
  invalidatePublicContext();
  revalidatePath(teamPath(teamId));
  return state;
}

export async function deleteTeamEventTypeAction(teamId: string, id: string, _prev: ActionState): Promise<ActionState> {
  const user = await requireUser();
  const state = await run(() => deleteTeamEventType(getDb(), sessionActor(user), teamId, id, Date.now()));
  if (state.status === "error") return state;
  invalidatePublicContext();
  redirect(teamPath(teamId));
}

export async function saveHostsAction(teamId: string, id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parsePayload(formData, hostsSchema);
  if (!parsed.ok) return parsed.state;
  const state = await run(() => setHosts(getDb(), sessionActor(user), teamId, id, { ...parsed.data, now: Date.now() }), "Hosts saved.");
  invalidatePublicContext();
  revalidatePath(`${teamPath(teamId)}/event-types/${id}`);
  return state;
}

export async function saveManagedAction(teamId: string, id: string, _prev: ActionState, formData: FormData): Promise<ActionState & { matched?: number }> {
  const user = await requireUser();
  const parsed = parsePayload(formData, managedSchema);
  if (!parsed.ok) return parsed.state;
  let detached: string[] = [];
  let takenOver: TakenOver[] = [];
  let matched = 0;
  const state = await run(async () => {
    ({ detached, takenOver, matched } = await setManaged(getDb(), sessionActor(user), teamId, id, { ...parsed.data, now: Date.now() }));
  }, "Assignments saved.");
  if (state.status === "success") await emailTakeovers(takenOver);
  invalidatePublicContext();
  revalidatePath(`${teamPath(teamId)}/event-types/${id}`);
  if (state.status === "success" && detached.length) {
    return { status: "success", message: `Saved. ${detached.length} member copy(ies) with upcoming bookings were kept as personal event types.`, matched };
  }
  return state.status === "success" ? { ...state, matched } : state;
}

/** One email per member whose event type was renamed for a managed template; failures are logged, not fatal. */
async function emailTakeovers(takenOver: TakenOver[]): Promise<void> {
  if (!takenOver.length) return;
  const db = getDb();
  const env = getEnv();
  const cipher = cipherFromEnv(env);
  const appUrl = env.APP_URL;
  for (const t of takenOver) {
    try {
      const [member] = await db.select({ email: userTable.email }).from(userTable).where(eq(userTable.id, t.userId));
      if (!member) continue;
      await enqueue(
        "emailSend",
        sealEmail(cipher, {
          to: member.email,
          template: "workflow",
          props: {
            subject: `Your event type /${t.oldSlug} was renamed`,
            body: `Your team's managed event type now uses /${t.oldSlug}, so yours was renamed to /${t.newSlug} and hidden. Nothing was deleted, and existing bookings are unchanged.`,
            bookingUrl: `${appUrl}/event-types/${t.eventTypeId}`,
          },
        }),
      );
    } catch (error) {
      logger.error("managed.takeover_email_failed", { eventTypeId: t.eventTypeId, error: error instanceof Error ? error.message : String(error) });
    }
  }
}
