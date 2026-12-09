import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { resetDatabase, testDatabase } from "./helpers";
import { appRoleUrl, createAppRole, pgError, removeOtherOrganizations, RLS_REFUSED } from "./tenant-helpers";

/**
 * Many organizations in one database (ADR-0023), checked for every tenant table the catalog lists,
 * so a table nobody remembered is covered too. Each table gets a row of organization A and one of
 * organization B, written by the owner with foreign keys and triggers off (only the isolation is
 * under test here, not the data's shape). Then, as a role under row-level security, organization A
 * must not read, change, delete or create B's rows, and B must see its own (the control).
 */

const ORG_A = "xr_org_a";
const ORG_B = "xr_org_b";

/** Tables that may hold one row per server until settings become per organization (Stage 3). */
const SINGLETONS = new Set(["instance_settings", "payment_settings"]);
/**
 * Every UPDATE or DELETE is refused by a statement trigger (ADR-0017), whatever the organization and
 * even when row-level security hides every row: for these tables only reading and creating test
 * the isolation.
 */
const APPEND_ONLY = new Set(["audit_event"]);
const TRIGGER_REFUSED = "P0001";

/** Values a table's check constraints need, where the generic value fails them (`n`: row 0 or 1). */
const later = "2030-01-07T11:00:00Z";
const OVERRIDES: Record<string, Record<string, (n: number) => unknown>> = {
  attribute: { slug: (n) => `region_${n}` },
  booking: { end_at: () => later },
  booking_host: { blocked_end: () => later },
  member_attribute: { value: () => "north" },
  out_of_office: { end_at: () => later },
  schedule: { user_id: () => randomUUID() },
  schedule_rule: { end_time: () => "17:00" },
  workflow: { event_type_id: () => randomUUID(), address: () => "ops@example.com" },
};

type ColumnInfo = {
  table: string;
  name: string;
  type: string;
  category: string;
  notnull: boolean;
  hasdefault: boolean;
  generated: boolean;
  labels: string[] | null;
};

let owner: ReturnType<typeof testDatabase>;
/** The owner's own connections, for plain SQL (row-level security does not apply to it). */
let ownerPool: Pool;
let app: ReturnType<typeof createTenantDatabase>;
const tables = new Map<string, ColumnInfo[]>();

/** A value for `column` in row `n` (0 or 1) of a test, as text PostgreSQL casts to the column type. */
function valueFor(column: ColumnInfo, n: number): unknown {
  const override = OVERRIDES[column.table]?.[column.name];
  if (override) return override(n);
  if (column.labels) return column.labels[n % column.labels.length];
  if (column.category === "A") return "{}";
  switch (column.type) {
    case "text":
    case "character varying":
      return `${column.name}-${randomUUID()}`;
    case "smallint":
    case "integer":
    case "bigint":
    case "numeric":
    case "real":
    case "double precision":
      return n + 1;
    case "boolean":
      return false;
    case "timestamp with time zone":
    case "timestamp without time zone":
      return "2030-01-07T10:00:00Z";
    case "date":
      return "2030-01-07";
    case "time without time zone":
      return "09:00";
    case "jsonb":
    case "json":
      return "{}";
    case "uuid":
      return randomUUID();
    case "inet":
      return "192.0.2.1";
    case "bytea":
      return "\\x00";
    default:
      throw new Error(`${column.table}.${column.name}: no test value for type ${column.type}; add one to OVERRIDES`);
  }
}

/** An INSERT of a row with every required column filled; `organization` null leaves the column default. */
function insertRow(table: string, n: number, organization: string | null): { text: string; values: unknown[] } {
  const cols = tables
    .get(table)!
    .filter((c) => c.name !== "organization_id" && !c.generated && ((c.notnull && !c.hasdefault) || OVERRIDES[table]?.[c.name] !== undefined));
  const names = cols.map((c) => `"${c.name}"`);
  const values = cols.map((c) => valueFor(c, n));
  const casts = cols.map((c, i) => `$${i + 1}::${c.labels ? `"${c.type}"` : c.type}`);
  if (organization !== null) {
    names.push(`"organization_id"`);
    values.push(organization);
    casts.push(`$${values.length}`);
  }
  if (names.length === 0) return { text: `INSERT INTO "${table}" DEFAULT VALUES`, values };
  return { text: `INSERT INTO "${table}" (${names.join(", ")}) VALUES (${casts.join(", ")})`, values };
}

async function countByOrganization(pool: Pool, table: string): Promise<Record<string, number>> {
  const { rows } = await pool.query<{ org: string; n: number }>(
    `SELECT organization_id AS org, count(*)::int AS n FROM "${table}" GROUP BY 1 ORDER BY 1`,
  );
  return Object.fromEntries(rows.map((r) => [r.org, r.n]));
}

beforeAll(async () => {
  owner = testDatabase();
  ownerPool = new Pool({ connectionString: owner.url, max: 2 });
  await createAppRole(owner.db);
  app = createTenantDatabase(appRoleUrl(owner.url), 2);

  const { rows } = await owner.db.execute<ColumnInfo>(sql`
    SELECT c.relname AS table, a.attname AS name,
           CASE WHEN t.typtype = 'e' THEN t.typname ELSE format_type(a.atttypid, NULL) END AS type,
           t.typcategory AS category, a.attnotnull AS notnull, a.atthasdef AS hasdefault,
           (a.attgenerated <> '' OR a.attidentity <> '') AS generated,
           (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid) AS labels
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_type t ON t.oid = a.atttypid
    WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'tenant_isolation')
    ORDER BY c.relname, a.attnum`);
  for (const row of rows) tables.set(row.table, [...(tables.get(row.table) ?? []), row]);

  // Singletons left by other files (payment_settings, instance_settings) would clash with B's row.
  await resetDatabase(owner.db);
  await removeOtherOrganizations(owner.db);
  await owner.db.execute(sql`INSERT INTO "organization" (id, name, slug) VALUES (${ORG_A}, 'A', ${ORG_A}), (${ORG_B}, 'B', ${ORG_B})`);
  const client = await ownerPool.connect();
  try {
    await client.query("BEGIN");
    // Foreign keys and triggers off: each table is filled on its own, with no parents.
    await client.query("SET LOCAL session_replication_role = replica");
    for (const table of tables.keys()) {
      const orgs = SINGLETONS.has(table) ? [ORG_B] : [ORG_A, ORG_B];
      for (const [n, org] of orgs.entries()) {
        const insert = insertRow(table, n, org);
        await client.query(insert.text, insert.values).catch((err: Error) => {
          throw new Error(`seeding ${table} for ${org}: ${err.message} (${insert.text})`);
        });
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
});

afterAll(async () => {
  await removeOtherOrganizations(owner.db);
  await app.close();
  await ownerPool.end();
  await owner.close();
});

describe("every tenant table, generated from the catalog (ADR-0023)", () => {
  it("finds the tenant tables", () => {
    expect(tables.size).toBeGreaterThan(50);
  });

  it("shows each organization only its own rows", async () => {
    const leaks: string[] = [];
    for (const table of tables.keys()) {
      const a = await runAsTenant(ORG_A, () => countByOrganization(app.pool, table));
      const b = await runAsTenant(ORG_B, () => countByOrganization(app.pool, table));
      const none = await countByOrganization(app.pool, table);
      const expectA = SINGLETONS.has(table) ? {} : { [ORG_A]: 1 };
      if (JSON.stringify(a) !== JSON.stringify(expectA)) leaks.push(`${table}: A sees ${JSON.stringify(a)}`);
      if (JSON.stringify(b) !== JSON.stringify({ [ORG_B]: 1 })) leaks.push(`${table}: B sees ${JSON.stringify(b)}`);
      if (JSON.stringify(none) !== "{}") leaks.push(`${table}: no organization sees ${JSON.stringify(none)}`);
    }
    expect(leaks).toEqual([]);
  });

  it("lets no organization change or delete another's rows", async () => {
    const wrong: string[] = [];
    for (const table of tables.keys()) {
      const touch = async (statement: string, as = ORG_A, other = ORG_B) => {
        try {
          const result = await runAsTenant(as, () => app.pool.query(statement, [other]));
          return { rows: result.rowCount ?? 0, code: undefined as string | undefined };
        } catch (err) {
          return { rows: 0, code: (err as { code?: string }).code };
        }
      };
      const update = await touch(`UPDATE "${table}" SET organization_id = organization_id WHERE organization_id = $1`);
      const remove = await touch(`DELETE FROM "${table}" WHERE organization_id = $1`);
      const expected = APPEND_ONLY.has(table) ? { rows: 0, code: TRIGGER_REFUSED } : { rows: 0, code: undefined };
      if (JSON.stringify(update) !== JSON.stringify(expected)) wrong.push(`${table}: update ${JSON.stringify(update)}`);
      if (JSON.stringify(remove) !== JSON.stringify(expected)) wrong.push(`${table}: delete ${JSON.stringify(remove)}`);
      // Nor move its own row into the other organization (a singleton's only row is B's).
      const move = SINGLETONS.has(table)
        ? await touch(`UPDATE "${table}" SET organization_id = $1`, ORG_B, ORG_A)
        : await touch(`UPDATE "${table}" SET organization_id = $1`);
      const refused = APPEND_ONLY.has(table) ? TRIGGER_REFUSED : RLS_REFUSED;
      if (move.code !== refused) wrong.push(`${table}: move ${JSON.stringify(move)}`);
    }
    expect(wrong).toEqual([]);
    // The owner still finds every row of B where it was.
    for (const table of tables.keys()) {
      expect({ table, counts: await countByOrganization(ownerPool, table) }).toMatchObject({
        table,
        counts: { [ORG_B]: 1 },
      });
    }
  });

  it("refuses a row written into another organization, or with no organization set", async () => {
    const wrong: string[] = [];
    for (const table of tables.keys()) {
      const intoB = insertRow(table, 1, ORG_B);
      const asA = await pgError(runAsTenant(ORG_A, () => app.pool.query(intoB.text, intoB.values))).catch(() => ({ code: "accepted" }));
      if (asA.code !== RLS_REFUSED) wrong.push(`${table}: A writing for B gave ${asA.code}`);
      // The column default falls back to `default` for the owner; a role under row-level security gets no row.
      const unset = insertRow(table, 0, null);
      const asNobody = await pgError(app.pool.query(unset.text, unset.values)).catch(() => ({ code: "accepted" }));
      if (asNobody.code !== RLS_REFUSED) wrong.push(`${table}: writing with no organization gave ${asNobody.code}`);
    }
    expect(wrong).toEqual([]);
  });
});
