import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import type { Database } from "./client";
import * as schema from "./schema";

/**
 * The organization of the work in progress. A request handler (or a job) wraps its work in
 * `runAsTenant`, and every query it makes runs on a connection whose `app.organization_id` is that
 * organization, which row-level security reads. Outside `runAsTenant` the setting is '', and a role
 * under row-level security sees no tenant rows at all.
 */
const tenant = new AsyncLocalStorage<string>();

/**
 * Runs `fn` for `organizationId`. The result is awaited inside the context: Drizzle query builders
 * are lazy thenables that only query when awaited, so returning one unawaited would run it after
 * the context has ended, with no organization.
 */
export function runAsTenant<T>(organizationId: string, fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  if (!organizationId) throw new Error("runAsTenant needs an organization id");
  return tenant.run(organizationId, async (): Promise<Awaited<T>> => {
    const result: Awaited<T> = await fn();
    return result;
  });
}

export function currentTenant(): string | undefined {
  return tenant.getStore();
}

type ConnectCallback = (
  err: Error | undefined,
  client: PoolClient | undefined,
  done: (release?: unknown) => void,
) => void;

/**
 * A pool that stamps the current organization on each connection as it is handed out. Drizzle
 * checks out a connection per query (`pool.query` goes through `connect`) and one per transaction,
 * so the setting always matches the caller's context. The setting is session-level and rewritten
 * on every checkout, so a reused connection never keeps an earlier caller's organization.
 */
export class TenantPool extends Pool {
  connect(): Promise<PoolClient>;
  connect(callback: ConnectCallback): void;
  connect(callback?: ConnectCallback): Promise<PoolClient> | void {
    const organizationId = tenant.getStore() ?? "";
    const stamped = super.connect().then(async (client) => {
      try {
        await client.query("SELECT set_config('app.organization_id', $1, false)", [organizationId]);
        return client;
      } catch (err) {
        client.release(err as Error);
        throw err;
      }
    });
    if (!callback) return stamped;
    stamped.then(
      (client) => callback(undefined, client, (release) => client.release(release as Error | undefined)),
      (err: Error) => callback(err, undefined, () => {}),
    );
  }
}

export function createTenantDatabase(
  connectionString: string,
  max = 10,
): { db: Database; pool: Pool; close: () => Promise<void> } {
  const pool = new TenantPool({ connectionString, max });
  return { db: drizzle(pool, { schema, casing: "snake_case" }), pool, close: () => pool.end() };
}
