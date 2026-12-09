import { eq } from "drizzle-orm";
import { delegationCredential } from "@/db/schema";
import type { IntegrationDeps } from "@/features/calendars/server/credentials";
import { peopleInDomain, provisionPerson } from "@/features/delegation/server/provision";
import { withoutOrganization } from "@/lib/jobs/enqueue";
import { delegationProvisionPayload } from "@/lib/jobs/queues";
import { logger } from "@/lib/logger";

export type DelegationProvisionDeps = {
  integrations: IntegrationDeps;
  /** Queues one person's provisioning (the fan-out). */
  enqueuePerson(userId: string): Promise<void>;
};

/**
 * `delegation.provision` (INT-020): a delegation's job queues one job per person in its domain;
 * a person's job connects (or removes) their delegated calendars. Idempotent; provider outages
 * throw so pg-boss retries.
 */
export function createDelegationProvisionHandler(deps: DelegationProvisionDeps) {
  return async (jobs: { id: string; data: unknown }[]): Promise<void> => {
    for (const job of jobs) {
      const payload = delegationProvisionPayload.parse(withoutOrganization(job.data));
      if ("userId" in payload) {
        const result = await provisionPerson(deps.integrations, payload.userId);
        logger.info("delegation.provisioned", { jobId: job.id, connected: result.connected.length, failed: result.failed.length, keptOwn: result.keptOwn.length, removed: result.removed });
        continue;
      }
      const [delegation] = await deps.integrations.db
        .select({ domain: delegationCredential.domain, enabled: delegationCredential.enabled })
        .from(delegationCredential)
        .where(eq(delegationCredential.id, payload.delegationId));
      if (!delegation?.enabled) continue; // removed or turned off meanwhile
      const people = await peopleInDomain(deps.integrations.db, delegation.domain);
      for (const userId of people) await deps.enqueuePerson(userId);
      logger.info("delegation.fanned_out", { jobId: job.id, people: people.length });
    }
  };
}
