import { sql } from "drizzle-orm";
import { pgPolicy, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Many organizations in one database (pilot). Every tenant table carries `organization_id`, and
 * row-level security limits each query to the organization in the connection setting
 * `app.organization_id` (set per checkout by db/tenant.ts). Roles that own the tables (migrations,
 * system jobs, a single-organization server that connects as the owner) are not subject to it.
 */

/** The organization of the current connection; '' or null when none is set. */
const current = sql`current_setting('app.organization_id', true)`;

export const organization = pgTable(
  "organization",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Every tenant table cascades from here, and a cascade runs past row-level security, so a role
  // under it may see and touch only its own organization's row.
  () => [
    pgPolicy("organization_isolation", {
      as: "permissive",
      for: "all",
      to: "public",
      using: sql`"id" = ${current}`,
      withCheck: sql`"id" = ${current}`,
    }),
  ],
);

/**
 * Default for `organization_id`: the current organization, or `default` (the one organization of
 * a server that has not been split) when none is set. For a role under row-level security the
 * policy's check then refuses a row written with no organization set.
 */
export const organizationIdDefault = sql`COALESCE(NULLIF(${current}, ''), 'default')`;

/** Rows of the current organization only, for reads and writes alike. */
export function tenantPolicy() {
  return pgPolicy("tenant_isolation", {
    as: "permissive",
    for: "all",
    to: "public",
    using: sql`"organization_id" = ${current}`,
    withCheck: sql`"organization_id" = ${current}`,
  });
}
