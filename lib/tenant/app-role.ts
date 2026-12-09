/**
 * The rights of the app role (ADR-0023), run as the owner of the tables. The app role serves
 * requests and runs jobs on a server with several organizations: it must not own the tables or be
 * a superuser, so row-level security shows it only the current organization's rows.
 *
 * - every table in `public`, but no writes to `organization` (deleting one cascades into every
 *   table) or `organization_domain` (which host serves which organization);
 * - the job queue: `pgboss` is read and appended to when a job is queued inside a transaction of
 *   the app's (pg-boss itself, the worker and the maintenance job connect as the owner);
 * - the same rights on tables later migrations and pg-boss create, as the owner.
 *
 * Returns the statements, so `cli grant-app-role` runs them and the docs and tests show the same.
 */
export function appRoleGrants(role: string, owner: string): string[] {
  for (const name of [role, owner]) if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Not a plain role name: ${name}`);
  if (role === "public" || role.startsWith("pg_") || role === owner) throw new Error(`${role} can't be the app role`);
  return [
    `GRANT USAGE ON SCHEMA public TO ${role}`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`,
    `GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${role}`,
    `REVOKE INSERT, UPDATE, DELETE ON organization, organization_domain FROM ${role}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA public GRANT USAGE ON SEQUENCES TO ${role}`,
    `CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION ${owner}`,
    `GRANT USAGE ON SCHEMA pgboss TO ${role}`,
    `GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA pgboss TO ${role}`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA pgboss GRANT SELECT, INSERT ON TABLES TO ${role}`,
  ];
}
