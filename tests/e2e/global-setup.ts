import { Pool } from "pg";

/**
 * Clears rate-limit counters before a run. Each test has its own client address (fixtures.ts), but
 * every run hands out the same addresses, so a quick rerun would start on the last run's counts
 * (the per-IP sign-up limit first). Never point this at production.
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
