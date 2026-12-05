import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { booking } from "@/db/schema";
import { emitFormNoBooking } from "@/features/webhooks/server/emit-form";
import { formNoBookingPayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";
import { startFormWorkflows } from "@/features/workflows/server/start";
import type { EnqueueJob } from "./booking-effects";

export type FormNoBookingDeps = {
  db: Database;
  enqueueDelivery(deliveryId: string): Promise<void>;
  /** Starts workflows with the no-booking form trigger. */
  enqueueJob: EnqueueJob;
  now: () => number;
};

/** FORM_SUBMITTED_NO_EVENT (API-014): runs after the grace period, emits when no booking carries the response. */
export function createFormNoBookingHandler(deps: FormNoBookingDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const { responseId } = formNoBookingPayload.parse(job.data);
      const [booked] = await deps.db.select({ id: booking.id }).from(booking).where(eq(booking.routingFormResponseId, responseId)).limit(1);
      if (booked) {
        logger.info("form.no_booking_skipped", { jobId: job.id });
        continue;
      }
      await emitFormNoBooking({ db: deps.db, enqueue: (id) => deps.enqueueDelivery(id), now: deps.now }, responseId);
      await startFormWorkflows(deps.db, deps.enqueueJob, "form_submitted_no_booking", responseId);
    }
  };
}
