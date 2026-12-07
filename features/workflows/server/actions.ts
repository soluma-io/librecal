"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { RoutingError } from "@/features/routing-forms/server/service";
import { TeamError } from "@/features/teams/server/access";
import type { ActionState } from "@/lib/actions";
import { requireUser } from "@/lib/auth/session";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { workflowInputSchema } from "../schemas";
import { duplicateWorkflow, saveWorkflowSteps, WorkflowError, type WorkflowScope, workflowScope } from "./service";
import { sessionActor } from "@/features/teams/server/actor";

/**
 * Multi-step workflow save (NTF-011) for an event type, a team or a routing form. Ownership is
 * checked by the service exactly as for the single-email actions. New webhook secrets come back
 * once, in the result; they are never readable again.
 */

const SCOPES = new Set(["event_type", "team", "routing_form"]);
const pathFor = (scope: WorkflowScope) => (scope.kind === "event_type" ? `/event-types/${scope.id}` : scope.kind === "team" ? `/teams/${scope.id}` : `/routing-forms/${scope.id}`);

export async function saveWorkflowStepsAction(
  scope: WorkflowScope,
  workflowId: string | null,
  payload: unknown,
): Promise<ActionState & { secrets?: { position: number; secret: string }[] }> {
  const user = await requireUser();
  if (!SCOPES.has(scope?.kind) || typeof scope.id !== "string" || scope.id.length === 0 || scope.id.length > 64) return { status: "error", message: "You can't change this workflow." };
  const parsed = workflowInputSchema.safeParse(payload);
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the workflow and try again." };
  try {
    const db = getDb();
    // An id from the form must belong to this scope, not just be manageable by the caller.
    if (workflowId) {
      const owned = await workflowScope(db, workflowId);
      const key = scope.kind === "event_type" ? "eventTypeId" : scope.kind === "team" ? "teamId" : "routingFormId";
      if (owned?.[key] !== scope.id) throw new WorkflowError("NOT_FOUND");
    }
    const { secrets } = await saveWorkflowSteps(
      db,
      cipherFromEnv(getEnv()),
      sessionActor(user),
      scope,
      workflowId,
      parsed.data,
    );
    revalidatePath(pathFor(scope));
    return { status: "success", message: "Workflow saved.", ...(secrets.length > 0 && { secrets }) };
  } catch (error) {
    if (error instanceof WorkflowError || error instanceof TeamError || error instanceof RoutingError) return { status: "error", message: "You can't change this workflow." };
    throw error;
  }
}

/** Duplicates a workflow into its own scope, disabled. New webhook secrets come back once. */
export async function duplicateWorkflowAction(id: string): Promise<ActionState & { id?: string; secrets?: { position: number; secret: string }[] }> {
  const user = await requireUser();
  if (typeof id !== "string" || id.length === 0 || id.length > 64) return { status: "error", message: "You can't copy this workflow." };
  try {
    const db = getDb();
    const scope = await workflowScope(db, id);
    const copy = await duplicateWorkflow(db, sessionActor(user), id, cipherFromEnv(getEnv()));
    if (scope?.eventTypeId) revalidatePath(`/event-types/${scope.eventTypeId}`);
    if (scope?.teamId) revalidatePath(`/teams/${scope.teamId}`);
    if (scope?.routingFormId) revalidatePath(`/routing-forms/${scope.routingFormId}`);
    return { status: "success", message: "Workflow copied. It is off until you turn it on.", id: copy.id, ...(copy.secrets.length > 0 && { secrets: copy.secrets }) };
  } catch (error) {
    if (error instanceof WorkflowError || error instanceof TeamError || error instanceof RoutingError) return { status: "error", message: "You can't copy this workflow." };
    throw error;
  }
}
