import { asc, eq } from "drizzle-orm";
import { routingForm, routingFormResponse, workflow, workflowStep } from "@/db/schema";
import { findBookingById } from "@/features/bookings/server/service";
import { STEP_RUNNERS } from "@/features/workflows/steps";
import type { StepDeps, StepSubject } from "@/features/workflows/steps/types";
import { stableJobId } from "@/lib/jobs/job-id";
import { workflowRunPayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";

export type WorkflowRunDeps = StepDeps;

/**
 * Runs one step of one workflow for one booking or form submission (NTF-005, NTF-011). Stale
 * steps are dropped: the workflow was disabled or deleted, the booking was cancelled (for
 * non-cancellation triggers) or moved (its start no longer matches), so reschedules and
 * cancellations need no job bookkeeping. A step that finishes queues the next position, at once
 * or delayed; the next job's id is derived from this job's, so a retry never schedules it twice.
 */
export function createWorkflowRunHandler(deps: WorkflowRunDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const payload = workflowRunPayload.parse(job.data);
      const [row] = await deps.db.select().from(workflow).where(eq(workflow.id, payload.workflowId));
      if (!row || !row.enabled) {
        logger.info("workflow.skipped_stale", { jobId: job.id });
        continue;
      }
      const steps = await deps.db.select().from(workflowStep).where(eq(workflowStep.workflowId, row.id)).orderBy(asc(workflowStep.position));
      const step = steps.find((s) => s.position === payload.position);
      if (!step) {
        logger.info("workflow.skipped_stale", { jobId: job.id });
        continue;
      }
      // A chain that waited in a delay while the workflow was edited must not run the new step.
      if (payload.position > 0 && payload.stepId !== undefined && payload.stepId !== step.id) {
        logger.info("workflow.step_changed", { jobId: job.id });
        continue;
      }
      const subject = await loadSubject(deps, payload, row.trigger);
      if (!subject) {
        logger.info("workflow.skipped_stale", { jobId: job.id });
        continue;
      }
      const outcome = await STEP_RUNNERS[step.kind](step, subject, { jobId: job.id, workflow: row }, deps);
      if (outcome.next === "stop") {
        logger.info("workflow.stopped", { jobId: job.id, reason: outcome.reason });
        continue;
      }
      const next = steps.find((s) => s.position === payload.position + 1);
      if (!next) {
        logger.info("workflow.sent", { jobId: job.id, trigger: row.trigger });
        continue;
      }
      if (!deps.enqueueJob) {
        logger.warn("workflow.chain_disabled", { jobId: job.id });
        continue;
      }
      await deps.enqueueJob(
        "workflowRun",
        { ...payload, position: next.position, stepId: next.id },
        { id: stableJobId(`${job.id}:next:${next.position}`), ...(outcome.next === "later" && { startAfter: new Date(outcome.at) }) },
      );
      logger.info("workflow.step_done", { jobId: job.id, position: payload.position });
    }
  };
}

/** The booking status a trigger's steps still apply to; any other status makes the run stale. */
export function expectedStatus(trigger: string): "cancelled" | "pending" | "rejected" | "accepted" {
  if (trigger === "booking_cancelled") return "cancelled";
  if (trigger === "booking_requested") return "pending";
  if (trigger === "booking_rejected") return "rejected";
  return "accepted";
}

async function loadSubject(deps: WorkflowRunDeps, payload: ReturnType<typeof workflowRunPayload.parse>, trigger: string): Promise<StepSubject | null> {
  if (payload.bookingId !== undefined) {
    const details = await findBookingById(deps.db, payload.bookingId);
    const stale = !details || details.booking.startAt.getTime() !== payload.expectedStart || details.booking.status !== expectedStatus(trigger);
    return stale ? null : { kind: "booking", details };
  }
  const [found] = await deps.db
    .select({ form: routingForm, response: routingFormResponse })
    .from(routingFormResponse)
    .innerJoin(routingForm, eq(routingForm.id, routingFormResponse.formId))
    .where(eq(routingFormResponse.id, payload.responseId!));
  return found ? { kind: "form", ...found } : null;
}
