import type { Database } from "@/db/client";
import { type ApiResult, bad, good } from "@/features/api/server/event-types";
import { TeamError } from "@/features/teams/server/access";
import { listFormWorkflows, listTeamWorkflows, listWorkflows, WorkflowError, type WorkflowView } from "@/features/workflows/server/service";
import type { TeamActor } from "@/features/teams/server/access";

/** Workflows through the API (API-009): one scope at a time, each with its steps. */

export type WorkflowQuery = { eventTypeId?: string; teamId?: string; routingFormId?: string };

const view = (w: WorkflowView) => ({
  id: w.id,
  name: w.name,
  trigger: w.trigger,
  offsetMinutes: w.offsetMinutes,
  enabled: w.enabled,
  isDefault: w.isDefault,
  eventTypeId: w.eventTypeId,
  teamId: w.teamId,
  routingFormId: w.routingFormId,
  createdAt: w.createdAt.toISOString(),
  // The service already shows a webhook step's url alone; the sealed secret never gets here.
  steps: w.steps.map((s) => ({ id: s.id, position: s.position, kind: s.kind, config: s.config })),
});

/** Exactly one of the three filters. A webhook step's secret is never part of an answer. */
export async function listApiWorkflows(
  db: Database,
  actor: TeamActor,
  query: WorkflowQuery,
): Promise<ApiResult<ReturnType<typeof view>[]>> {
  const given = (["eventTypeId", "teamId", "routingFormId"] as const).filter((key) => query[key] !== undefined);
  if (given.length !== 1) return bad("validation_failed", "Invalid query.", [{ path: "(query)", issue: "Send exactly one of eventTypeId, teamId or routingFormId" }]);
  const [key] = given;
  const id = query[key]!;
  if (!id || id.length > 64) return bad("validation_failed", "Invalid query.", [{ path: key, issue: "Expected an id" }]);
  try {
    const found =
      key === "eventTypeId"
        ? await listWorkflows(db, actor.id, id)
        : key === "teamId"
          ? await listTeamWorkflows(db, actor, id)
          : await listFormWorkflows(db, actor, id);
    return good(found.map(view));
  } catch (error) {
    if (error instanceof WorkflowError) return bad("not_found", "No such routing form.");
    if (error instanceof TeamError) return error.code === "FORBIDDEN" ? bad("forbidden", "Only team admins can see team workflows.") : bad("not_found", "No such team.");
    throw error;
  }
}
