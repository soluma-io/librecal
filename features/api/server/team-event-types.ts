import { z } from "zod";
import type { Database } from "@/db/client";
import { eventTypeFormSchema } from "@/features/event-types/schemas";
import { hostsSchema, SCHEDULING_TYPES } from "@/features/teams/schemas";
import { requireTeam, TeamError, type TeamActor } from "@/features/teams/server/access";
import {
  createTeamEventType,
  deleteTeamEventType,
  getTeamEventType,
  listTeamEventTypes,
  setHosts,
  setTeamEventTypeEnabled,
  type TeamEventTypeView,
  updateTeamEventType,
} from "@/features/teams/server/event-types";
import { type ApiResult, bad, createForm, currentForm, eventTypeView, good, invalid, splitBody } from "./event-types";

/** Team event types through the REST API (API-009): the editor's schemas, the team's role checks. */

/** The body of `POST /api/v1/teams/{id}/event-types`: the editor's fields and the kind of team event type. */
export const createTeamEventTypeInput = z.object({ schedulingType: z.enum(SCHEDULING_TYPES) });

/** What a team event type adds to the personal view: its kind, its host settings and its hosts. */
export function teamEventTypeView(et: TeamEventTypeView) {
  return {
    // A team event type is booked through the team page, so the personal `url` stays null.
    ...eventTypeView(et, { appUrl: "", username: null }),
    teamId: et.teamId,
    schedulingType: et.schedulingType,
    assignAllTeamMembers: et.assignAllTeamMembers,
    rescheduleWithSameHost: et.rescheduleWithSameHost,
    allowSelectiveHosts: et.allowSelectiveHosts,
    roundRobinWindowDays: et.roundRobinWindowDays,
    roundRobinOrdering: et.roundRobinOrdering,
    roundRobinWeightsEnabled: et.roundRobinWeightsEnabled,
    roundRobinReset: et.roundRobinReset,
    roundRobinBasis: et.roundRobinBasis,
    roundRobinIncludeNoShows: et.roundRobinIncludeNoShows,
    roundRobinAdjustNewHosts: et.roundRobinAdjustNewHosts,
    roundRobinMaxLead: et.roundRobinMaxLead,
    hosts: et.hosts.map((h) => ({ userId: h.userId, name: h.name, email: h.email, isFixed: h.isFixed, weight: h.weight, priority: h.priority, scheduleId: h.scheduleId, groupId: h.groupId })),
    // Set only where a private team hides the other hosts from a member.
    ...(et.otherHostCount !== undefined && { otherHostCount: et.otherHostCount }),
  };
}

/** `FORBIDDEN` without a detail after the role check is the schedule: it is not one of the team's. */
function teamFailure(error: unknown): ApiResult<never> {
  if (!(error instanceof TeamError)) throw error;
  switch (error.code) {
    case "NOT_FOUND":
      return bad("not_found", "No such team or event type.");
    case "FORBIDDEN":
      if (error.detail === "has_upcoming_bookings") return bad("conflict", "This event type has upcoming bookings. Cancel them or turn it off instead.");
      if (error.detail === "managed") return bad("validation_failed", "Use the managed assignees for managed event types.");
      return bad("forbidden", "Only team admins can change team event types.");
    case "SLUG_TAKEN":
      return bad("conflict", "The team already has an event type with that slug.");
    case "NOT_A_HOST":
      return bad("validation_failed", "Hosts must be members of the team.", [{ path: "hosts", issue: "Not a member of the team" }]);
    default:
      throw error;
  }
}

async function guarded<T>(run: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  try {
    return await run();
  } catch (error) {
    return teamFailure(error);
  }
}

/** A schedule that is not the team's surfaces as a bare FORBIDDEN once the caller is known to manage the team. */
async function writing<T>(
  db: Database,
  actorId: TeamActor,
  teamId: string,
  run: () => Promise<ApiResult<T>>,
): Promise<ApiResult<T>> {
  return guarded(async () => {
    await requireTeam(db, actorId, teamId, "manage");
    try {
      return await run();
    } catch (error) {
      if (error instanceof TeamError && error.code === "FORBIDDEN" && !error.detail) return bad("validation_failed", "Invalid body.", [{ path: "scheduleId", issue: "Not one of the team's schedules" }]);
      throw error;
    }
  });
}

export async function listApiTeamEventTypes(
  db: Database,
  actorId: TeamActor,
  teamId: string,
): Promise<ApiResult<ReturnType<typeof teamEventTypeView>[]>> {
  return guarded(async () => good((await listTeamEventTypes(db, actorId, teamId)).map(teamEventTypeView)));
}

/** From the member-level list, so a private team's other hosts stay hidden (not from `getTeamEventType`, which is admin-only). */
export async function getApiTeamEventType(db: Database, actorId: TeamActor, teamId: string, id: string) {
  return guarded(async () => {
    const found = (await listTeamEventTypes(db, actorId, teamId)).find((v) => v.id === id);
    return found ? good(teamEventTypeView(found)) : bad("not_found", "No such team or event type.");
  });
}

/** What the admin sees after a write: every host. */
async function adminView(db: Database, actorId: TeamActor, teamId: string, id: string) {
  return good(teamEventTypeView(await getTeamEventType(db, actorId, teamId, id)));
}

export async function createApiTeamEventType(db: Database, actorId: TeamActor, teamId: string, body: unknown) {
  const split = splitBody(body);
  if (!split.ok) return split;
  const { schedulingType: kind, ...form } = split.data.form;
  const type = createTeamEventTypeInput.safeParse({ schedulingType: kind });
  if (!type.success) return invalid(type.error);
  const parsed = createForm(form);
  if (!parsed.success) return invalid(parsed.error);
  return writing(db, actorId, teamId, async () => {
    const id = await createTeamEventType(db, actorId, teamId, type.data.schedulingType, parsed.data);
    if (split.data.enabled === false) await setTeamEventTypeEnabled(db, actorId, teamId, id, false);
    return adminView(db, actorId, teamId, id);
  });
}

export async function patchApiTeamEventType(
  db: Database,
  actorId: TeamActor,
  teamId: string,
  id: string,
  body: unknown,
) {
  const split = splitBody(body);
  if (!split.ok) return split;
  return writing(db, actorId, teamId, async () => {
    const current = await getTeamEventType(db, actorId, teamId, id);
    const parsed = eventTypeFormSchema.safeParse({ ...currentForm(current), ...split.data.form });
    if (!parsed.success) return invalid(parsed.error);
    await updateTeamEventType(db, actorId, teamId, id, parsed.data);
    if (split.data.enabled !== undefined) await setTeamEventTypeEnabled(db, actorId, teamId, id, split.data.enabled);
    return adminView(db, actorId, teamId, id);
  });
}

export async function deleteApiTeamEventType(
  db: Database,
  actorId: TeamActor,
  teamId: string,
  id: string,
  now: number,
) {
  return writing(db, actorId, teamId, async () => {
    await deleteTeamEventType(db, actorId, teamId, id, now);
    return good(null);
  });
}

export async function putApiHosts(
  db: Database,
  actorId: TeamActor,
  teamId: string,
  id: string,
  body: unknown,
  now: number,
) {
  const parsed = hostsSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  return writing(db, actorId, teamId, async () => {
    await setHosts(db, actorId, teamId, id, { ...parsed.data, now });
    return adminView(db, actorId, teamId, id);
  });
}
