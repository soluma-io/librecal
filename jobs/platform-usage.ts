import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database, Tx } from "@/db/client";
import { organization } from "@/db/schema";
import { runAsTenant } from "@/db/tenant";
import { usedSeats } from "@/lib/entitlements";
import type { QueuePayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";

export type PlatformUsageDeps = {
  /** The owner's connection: the cron reads every organization. */
  db: Database;
  /** Queues the event inside `tx` (pg-boss `fromDrizzle`), as the organization `runAsTenant` names. */
  enqueue: (tx: Tx, payload: QueuePayload<"platformEvent">) => Promise<void>;
  /** PLATFORM_EVENTS_URL is set and MULTI_TENANT is on: otherwise there is nobody to tell. */
  enabled: boolean;
  now?: () => number;
};

/**
 * Cron, every 15 minutes (ADR-0023, Stage 5): tells the control plane when an organization's seats
 * (its accounts that are not disabled) changed. The count is compared with `reported_seats`, the
 * number last sent, so every way of adding, enabling, disabling or deleting an account is caught
 * without each one queueing its own event. The event is queued and `reported_seats` moved in one
 * transaction, so each change is sent once.
 */
export function createPlatformUsageHandler(deps: PlatformUsageDeps) {
  const now = deps.now ?? Date.now;
  return async (): Promise<void> => {
    if (!deps.enabled) return;
    const organizations = await deps.db
      .select({ id: organization.id, reportedSeats: organization.reportedSeats, seatLimit: organization.seatLimit })
      .from(organization)
      .orderBy(asc(organization.id));
    let sent = 0;
    for (const org of organizations) {
      const seats = await usedSeats(deps.db, org.id);
      if (seats === org.reportedSeats) continue;
      const moved = await runAsTenant(org.id, () =>
        deps.db.transaction(async (tx) => {
          // Only from the count this run read: a second worker that got there first wins.
          const was = org.reportedSeats === null ? isNull(organization.reportedSeats) : eq(organization.reportedSeats, org.reportedSeats);
          const rows = await tx
            .update(organization)
            .set({ reportedSeats: seats })
            .where(and(eq(organization.id, org.id), was))
            .returning({ id: organization.id });
          if (rows.length === 0) return false;
          await deps.enqueue(tx, {
            type: "organization.seats_changed",
            occurredAt: now(),
            data: { seats, previousSeats: org.reportedSeats, seatLimit: org.seatLimit },
          });
          return true;
        }),
      );
      if (moved) sent++;
    }
    if (sent > 0) logger.info("platform.usage_reported", { organizations: sent });
  };
}
