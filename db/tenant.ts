import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import { headers } from "next/headers";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import type { Database } from "./client";
import * as schema from "./schema";
import { isMultiTenant, ORGANIZATION_HEADER } from "@/lib/tenant/mode";
import { DEFAULT_ORGANIZATION_ID } from "./schema/organization";

export { isMultiTenant, ORGANIZATION_HEADER };

/**
 * The organization of the work in progress (ADR-0023). A job (or any code outside a request) wraps
 * its work in `runAsTenant`; a request gets its organization from the header `proxy.ts` sets from
 * the host. Every query then runs on a connection whose `app.organization_id` is that organization,
 * which row-level security reads. With no organization the setting is '', and a role under
 * row-level security sees no tenant rows at all.
 */
// On globalThis like the pool: Next loads this module once per bundle (instrumentation, pages,
// route handlers), and the pool made in one must see `runAsTenant` called from another.
const globalForTenant = globalThis as unknown as { __meetpadTenant?: AsyncLocalStorage<string> };
const tenant = (globalForTenant.__meetpadTenant ??= new AsyncLocalStorage<string>());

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

/** The organization `runAsTenant` set, if any. */
export function currentTenant(): string | undefined {
  return tenant.getStore();
}

/**
 * The organization of the request being served, from the header `proxy.ts` set. Undefined outside
 * a request (jobs, scripts, startup) and on a request the proxy did not resolve. Other errors of
 * `headers()` (for example a call inside a page's `after()`) are real mistakes and are thrown.
 */
export async function requestHeaderOrganization(): Promise<string | undefined> {
  try {
    return (await headers()).get(ORGANIZATION_HEADER) || undefined;
  } catch (error) {
    if (error instanceof Error && error.message.includes("outside a request scope")) return undefined;
    throw error;
  }
}

/**
 * The organization the current work runs as: `runAsTenant`'s, else the request's. On a server with
 * one organization that is always `default`. On a server with several, undefined means none: code
 * then sees no tenant rows, and writes that need one are refused.
 */
export async function currentOrganization(): Promise<string | undefined> {
  const fromContext = tenant.getStore();
  if (fromContext) return fromContext;
  if (!isMultiTenant()) return DEFAULT_ORGANIZATION_ID;
  return requestHeaderOrganization();
}

/**
 * `currentOrganization` for code that can't wait: `runAsTenant`'s organization, else `default` on
 * a server with one organization, else the header of the request being served, read from Next's
 * request store (the store `headers()` reads; it is not public API, so
 * db/tenant-now.test.ts proves it on every upgrade). Undefined outside a request.
 */
export function currentOrganizationNow(): string | undefined {
  const fromContext = tenant.getStore();
  if (fromContext) return fromContext;
  if (!isMultiTenant()) return DEFAULT_ORGANIZATION_ID;
  const store = workUnitAsyncStorage.getStore();
  return store?.type === "request" ? store.headers.get(ORGANIZATION_HEADER) || undefined : undefined;
}

/**
 * `key` for an in-process cache, prefixed with the current organization: two organizations may
 * use the same username, slug or settings key, and a cached value must never cross to the other.
 */
export async function organizationCacheKey(key: string): Promise<string> {
  return `${(await currentOrganization()) ?? ""}\u0000${key}`;
}

/**
 * The prefix `organizationCacheKey` gives the current organization's entries, for dropping them
 * all at once (a save in one organization leaves the others' cached entries alone). Undefined when
 * no organization is known: then the caller drops every entry.
 */
export function organizationCachePrefixNow(): string | undefined {
  const organizationId = currentOrganizationNow();
  return organizationId === undefined ? undefined : `${organizationId}\u0000`;
}

/** Drops the current organization's entries of `cache`, or every entry when none is known. */
export function forgetOrganizationEntries(cache: { forget(prefix: string): void; clear(): void }): void {
  const prefix = organizationCachePrefixNow();
  if (prefix === undefined) cache.clear();
  else cache.forget(prefix);
}

/** Like `currentOrganization`, for work that must not run without one. */
export async function requireOrganization(): Promise<string> {
  const organizationId = await currentOrganization();
  if (!organizationId) throw new Error("This work needs an organization, and none is set (runAsTenant or a request host).");
  return organizationId;
}

type ConnectCallback = (
  err: Error | undefined,
  client: PoolClient | undefined,
  done: (release?: unknown) => void,
) => void;

export type TenantPoolOptions = PoolConfig & {
  /**
   * Finds the organization for a checkout when no `runAsTenant` context is set. The app's pool
   * uses `currentOrganization` (the request's host); without it, only `runAsTenant` counts.
   */
  resolveOrganization?: () => Promise<string | undefined>;
};

/**
 * A pool that stamps the current organization on each connection as it is handed out. Drizzle
 * checks out a connection per query (`pool.query` goes through `connect`) and one per transaction,
 * so the setting always matches the caller's context. The setting is session-level and rewritten
 * on every checkout, so a reused connection never keeps an earlier caller's organization.
 */
export class TenantPool extends Pool {
  private readonly resolveOrganization?: () => Promise<string | undefined>;

  constructor({ resolveOrganization, ...config }: TenantPoolOptions = {}) {
    super(config);
    this.resolveOrganization = resolveOrganization;
  }

  private async organizationForCheckout(): Promise<string> {
    const fromContext = tenant.getStore();
    if (fromContext) return fromContext;
    return (await this.resolveOrganization?.()) ?? "";
  }

  connect(): Promise<PoolClient>;
  connect(callback: ConnectCallback): void;
  connect(callback?: ConnectCallback): Promise<PoolClient> | void {
    const stamped = this.organizationForCheckout().then((organizationId) =>
      super.connect().then(async (client) => {
        try {
          await client.query("SELECT set_config('app.organization_id', $1, false)", [organizationId]);
          return client;
        } catch (err) {
          client.release(err as Error);
          throw err;
        }
      }),
    );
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
  options: Pick<TenantPoolOptions, "resolveOrganization"> = {},
): { db: Database; pool: Pool; close: () => Promise<void> } {
  const pool = new TenantPool({ connectionString, max, ...options });
  return { db: drizzle(pool, { schema, casing: "snake_case" }), pool, close: () => pool.end() };
}
