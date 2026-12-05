import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { booking, routingFormResponse } from "@/db/schema";
import type { EnqueueJob } from "@/jobs/booking-effects";
import { stableJobId } from "@/lib/jobs/job-id";
import type { FormTrigger } from "../schemas";
import { activeFormWorkflows, activeWorkflows } from "./service";

/**
 * Starts workflows that no booking event drives (NTF-011): a no-show mark and routing form
 * submissions. Each enqueues position 0 with a deterministic id, so a retry never starts a chain twice.
 */

/** Position 0 of each enabled `no_show_updated` workflow for the booking's event type. */
export async function startNoShowWorkflows(db: Database, enqueueJob: EnqueueJob, bookingId: string, now: number): Promise<void> {
  const [row] = await db.select({ eventTypeId: booking.eventTypeId, startAt: booking.startAt }).from(booking).where(eq(booking.id, bookingId));
  if (!row) return;
  for (const w of await activeWorkflows(db, row.eventTypeId)) {
    if (w.trigger !== "no_show_updated") continue;
    await enqueueJob(
      "workflowRun",
      { workflowId: w.id, position: 0, bookingId, expectedStart: row.startAt.getTime() },
      { id: stableJobId(`workflow:${w.id}:${bookingId}:no_show:${now}`) },
    );
  }
}

/** Position 0 of each enabled workflow with this trigger on the response's form or its team. */
export async function startFormWorkflows(db: Database, enqueueJob: EnqueueJob, trigger: FormTrigger, responseId: string): Promise<void> {
  const [response] = await db.select({ formId: routingFormResponse.formId }).from(routingFormResponse).where(eq(routingFormResponse.id, responseId));
  if (!response) return;
  for (const w of await activeFormWorkflows(db, response.formId, trigger)) {
    await enqueueJob("workflowRun", { workflowId: w.id, position: 0, responseId }, { id: stableJobId(`workflow:${w.id}:${responseId}:${trigger}`) });
  }
}
