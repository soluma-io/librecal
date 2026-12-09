import { Pool } from "pg";

/**
 * All E2E traffic comes from one IP, so clear rate-limit counters before a run; otherwise
 * repeated local runs trip the (intentional) per-IP sign-up limit. Never point this at production.
 */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) return;
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query('DELETE FROM "rate_limit"');
    // A server with several organizations (CI's E2E job) answers only on known hosts: the base
    // URL's host serves the default organization, like meet.soluma.io does on Soluma's server.
    if (process.env.E2E_MULTI_TENANT) {
      const host = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000").hostname;
      await pool.query(
        `INSERT INTO "organization_domain" ("host", "organization_id", "is_primary") VALUES ($1, 'default', true) ON CONFLICT ("host") DO NOTHING`,
        [host],
      );
    }
  } finally {
    await pool.end();
  }
}
