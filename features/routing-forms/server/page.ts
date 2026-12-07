import { notFound } from "next/navigation";
import type { Database } from "@/db/client";
import type { TeamViewer } from "@/features/teams/components/team-tabs";
import { TeamError } from "@/features/teams/server/access";
import { isAdmin, type TeamActor } from "@/features/teams/server/actor";
import { getTeam } from "@/features/teams/server/service";
import { listResponses, RoutingError } from "./service";

/**
 * What the form pages read, and who may read it. A person's own form opens under Routing forms; a
 * team's form opens only under its own team, for someone who runs the team. Every refusal is a
 * RoutingError or a TeamError, which the pages draw as the 404 page.
 */

export type ManagedTeam = { team: { id: string; name: string }; viewer: TeamViewer };

/** A team, and who is looking, for an admin or one of its managers; anyone else gets a TeamError. */
export async function loadManagedTeam(db: Database, actor: TeamActor, teamId: string): Promise<ManagedTeam> {
  // getTeam asks requireTeam for "manage" first.
  const { id, name, isManager, inTeam } = await getTeam(db, actor, teamId);
  return { team: { id, name }, viewer: { admin: isAdmin(actor), manager: isManager, inTeam } };
}

/** A person's own form and its responses. A team's form is NOT_FOUND here: it lives under its team. */
export async function loadOwnFormPage(db: Database, actor: TeamActor, formId: string) {
  const found = await listResponses(db, actor, formId);
  if (found.form.teamId !== null) throw new RoutingError("NOT_FOUND");
  return found;
}

/**
 * A team's form, its responses and the team, for someone who runs the team. The team is checked
 * first; a form of another team (even one the person also runs) is NOT_FOUND.
 */
export async function loadTeamFormPage(db: Database, actor: TeamActor, teamId: string, formId: string) {
  const managed = await loadManagedTeam(db, actor, teamId);
  const found = await listResponses(db, actor, formId);
  if (found.form.teamId !== teamId) throw new RoutingError("NOT_FOUND");
  return { ...managed, ...found };
}

/** The 404 page for any refusal from the loaders above; anything else is a real error. */
export async function orFormNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof RoutingError && error.code === "NOT_FOUND") notFound();
    if (error instanceof TeamError && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")) notFound();
    throw error;
  }
}
