import type { Pool } from "pg";

/**
 * Why the app's database role can't serve several organizations, or null when it can (ADR-0023).
 * Row-level security does not apply to a superuser, a role with BYPASSRLS, or the owner of a table:
 * such a connection would see every organization's rows.
 */
export async function appRoleProblem(pool: Pick<Pool, "query">): Promise<string | null> {
  const { rows } = await pool.query<{ role: string; super: boolean; bypass: boolean; owned: number }>(
    `SELECT r.rolname AS role, r.rolsuper AS super, r.rolbypassrls AS bypass,
            (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND pg_has_role(r.oid, c.relowner, 'USAGE')) AS owned
       FROM pg_roles r WHERE r.rolname = current_user`,
  );
  const row = rows[0];
  if (!row) return "the database role was not found";
  if (row.super) return `the role ${row.role} is a superuser`;
  if (row.bypass) return `the role ${row.role} has BYPASSRLS`;
  if (row.owned > 0) return `the role ${row.role} owns ${row.owned} table(s) (or is a member of their owner)`;
  return null;
}
