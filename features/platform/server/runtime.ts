import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import type { PlatformDeps } from "./organizations";

/**
 * The platform service's dependencies in a running server: the environment, the cipher bound to
 * the organization being created, and jobs queued inside the service's own transaction.
 */
export function platformDeps(): PlatformDeps {
  const env = getEnv();
  return {
    env,
    cipher: (organizationId) => cipherFromEnv(env).forOrganization(organizationId),
    enqueue: async (tx, key, payload, options) => {
      await enqueue(key, payload, { ...options, db: fromDrizzle(tx, sql) });
    },
  };
}
