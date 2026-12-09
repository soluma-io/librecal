import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";
import { currentOrganization, TenantPool } from "./tenant";

export type Database = NodePgDatabase<typeof schema>;

export function createDatabase(connectionString: string, max = 10): { db: Database; pool: Pool } {
  const pool = new Pool({ connectionString, max });
  return { db: drizzle(pool, { schema, casing: "snake_case" }), pool };
}

// One pool per process. Stored on globalThis so Next.js dev hot reloads don't leak pools.
const globalForDb = globalThis as unknown as {
  __meetpadDb?: { db: Database; pool: Pool };
  __meetpadOwnerDb?: { db: Database; pool: Pool };
};

/**
 * The app's pool (ADR-0023). Each connection it hands out carries the current organization: the
 * `runAsTenant` context, else the request's host, else (one organization per server) `default`.
 */
function instance() {
  globalForDb.__meetpadDb ??= (() => {
    const pool = new TenantPool({ connectionString: getEnv().DATABASE_URL, max: getEnv().DATABASE_POOL_MAX, resolveOrganization: currentOrganization });
    return { db: drizzle(pool, { schema, casing: "snake_case" }), pool };
  })();
  return globalForDb.__meetpadDb;
}

export const getDb = (): Database => instance().db;
export const getPool = (): Pool => instance().pool;

/**
 * The owner's pool, for work about the whole server: migrations, the job queue's own tables,
 * maintenance and metrics. `DATABASE_OWNER_URL` when set; a server with one URL uses its app pool,
 * which then connects as the owner anyway.
 */
function ownerInstance() {
  const env = getEnv();
  if (!env.DATABASE_OWNER_URL) return instance();
  globalForDb.__meetpadOwnerDb ??= createDatabase(env.DATABASE_OWNER_URL, 3);
  return globalForDb.__meetpadOwnerDb;
}

export const getOwnerDb = (): Database => ownerInstance().db;
export const getOwnerPool = (): Pool => ownerInstance().pool;

/** The connection string of the owner role: `DATABASE_OWNER_URL`, else `DATABASE_URL`. */
export function ownerDatabaseUrl(env: { DATABASE_URL: string; DATABASE_OWNER_URL?: string }): string {
  return env.DATABASE_OWNER_URL ?? env.DATABASE_URL;
}

/** A Drizzle transaction handle; services accept either so they compose inside transactions. */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Tx;
