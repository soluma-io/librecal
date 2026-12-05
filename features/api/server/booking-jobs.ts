import { getDb } from "@/db/client";
import { startNoShowWorkflows } from "@/features/workflows/server/start";
import { emitWebhooks } from "@/features/webhooks/server/emit";
import { enqueue } from "@/lib/jobs/enqueue";
import { errorSummary, logger } from "@/lib/logger";
import { type BookingActionJobs, inTransaction } from "./booking-actions";

/** The real follow-up jobs of the API's booking actions: the queue and the webhooks. */
export const bookingActionJobs: BookingActionJobs = {
  async bookingProcess(tx, payload) {
    await enqueue("bookingProcess", payload, inTransaction(tx));
  },
  async emailSend(payload) {
    await enqueue("emailSend", payload);
  },
  async noShowChanged(bookingId) {
    await emitWebhooks(
      { db: getDb(), enqueue: async (deliveryId) => void (await enqueue("webhookDeliver", { deliveryId })) },
      { trigger: "BOOKING_NO_SHOW_UPDATED", bookingId },
    ).catch((error) => logger.error("webhooks.no_show_emit_failed", { bookingId, ...errorSummary(error) }));
    await startNoShowWorkflows(getDb(), async (key, payload, options) => void (await enqueue(key, payload, options)), bookingId, Date.now()).catch((error) =>
      logger.error("workflows.no_show_start_failed", { bookingId, ...errorSummary(error) }),
    );
  },
};
