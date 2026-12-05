import type { Database } from "@/db/client";
import { findBookingById } from "@/features/bookings/server/service";
import { emitWebhooks } from "@/features/webhooks/server/emit";
import { bookingStartedPayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";

export type BookingStartedDeps = { db: Database; enqueueDelivery(deliveryId: string): Promise<void> };

/** MEETING_STARTED webhooks (API-014), for bookings that are still accepted and still start when the job was scheduled. */
export function createBookingStartedHandler(deps: BookingStartedDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const payload = bookingStartedPayload.parse(job.data);
      const details = await findBookingById(deps.db, payload.bookingId);
      if (!details || details.booking.status !== "accepted" || details.booking.startAt.getTime() !== payload.expectedStart) {
        logger.info("booking.started_skipped", { jobId: job.id });
        continue;
      }
      await emitWebhooks(
        { db: deps.db, enqueue: (id) => deps.enqueueDelivery(id) },
        { trigger: "MEETING_STARTED", bookingId: details.booking.id, eventKey: `${details.booking.id}:started:${payload.expectedStart}` },
      );
    }
  };
}
