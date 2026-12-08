import { getIntegrationDeps } from "@/features/calendars/server/runtime";
import { enqueue } from "@/lib/jobs/enqueue";
import type { DelegationDeps } from "./service";

/** Web-process wiring: the integration layer and the provisioning queue (INT-020). */
export function delegationDeps(): DelegationDeps {
  return {
    integrations: getIntegrationDeps(),
    enqueue: async (job) => {
      await enqueue("delegationProvision", job);
    },
  };
}
