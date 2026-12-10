/**
 * Operator CLI (`node cli.js <command>` in the image, `npm run db:migrate` locally).
 */
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss } from "pg-boss";
import { Pool } from "pg";
import { createDatabase, type Database, ownerDatabaseUrl } from "@/db/client";
import { runMigrations } from "@/db/migrate";
import { organization, user } from "@/db/schema";
import { DEFAULT_ORGANIZATION_ID, ORGANIZATION_ID_PATTERN } from "@/db/schema/organization";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { resetTwoFactorByEmail } from "@/features/account/server/two-factor";
import {
  addOrganizationDomain,
  type Limits,
  ORGANIZATION_STATUSES,
  type OrganizationPatch,
  type OrganizationStatus,
  organizationUsage,
  periodFromQuery,
  type PlatformDeps,
  provisionOrganization,
  updateOrganization,
} from "@/features/platform/server/organizations";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { rotateKeys } from "@/lib/crypto/rotate";
import { EnvValidationError, getEnv } from "@/lib/env";
import { startBoss } from "@/lib/jobs/boss";
import { enqueueWith } from "@/lib/jobs/enqueue";
import { appRoleGrants } from "@/lib/tenant/app-role";

/**
 * Every command connects as the owner (DATABASE_OWNER_URL, else DATABASE_URL): they do work across
 * organizations or set up the database. Row-level security does not limit the owner, so commands
 * about one account name its organization (`--organization`, default `default`) and filter by it;
 * the connection is stamped with it as well, so rows they write (the audit log) belong to it.
 */
async function withDb(fn: (db: Database) => Promise<void>) {
  const { db, pool } = createDatabase(ownerDatabaseUrl(getEnv()), 2);
  try {
    await fn(db);
  } finally {
    await pool.end();
  }
}

async function inOrganization(fn: (db: Database, organizationId: string) => Promise<void>) {
  const organizationId = option("--organization") ?? DEFAULT_ORGANIZATION_ID;
  const { db, pool } = createTenantDatabase(ownerDatabaseUrl(getEnv()), 2);
  try {
    const [found] = await db.select({ id: organization.id }).from(organization).where(eq(organization.id, organizationId));
    if (!found) throw new Error(`No organization ${organizationId}.`);
    await runAsTenant(organizationId, () => fn(db, organizationId));
  } finally {
    await pool.end();
  }
}

/** `--name value` from the command line. */
function option(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at > 2 ? process.argv[at + 1]?.trim() || undefined : undefined;
}

/** Options followed by a value; any other `--flag` stands alone. */
const VALUED_OPTIONS = new Set([
  "--organization",
  "--admin-email",
  "--plan",
  "--seat-limit",
  "--sms-daily-limit",
  "--custom-domains",
  "--host",
  "--name",
  "--status",
  "--from",
  "--to",
]);

/** A limit option: a whole number, `none` for no limit (null), or unset (undefined). */
function limitOption(name: string): number | null | undefined {
  const value = option(name);
  if (value === undefined) return undefined;
  if (value === "none") return null;
  if (!/^\d{1,7}$/.test(value)) throw new Error(`${name} takes a whole number or "none".`);
  return Number(value);
}

/** `--custom-domains yes|no|none`: allowed, not allowed, or no limit (null). */
function customDomainsOption(): boolean | null | undefined {
  const value = option("--custom-domains");
  if (value === undefined) return undefined;
  if (value === "yes") return true;
  if (value === "no") return false;
  if (value === "none") return null;
  throw new Error('--custom-domains takes "yes", "no" or "none".');
}

/** The plan and limit options shared by create-organization and update-organization; unset ones left out. */
function limitOptions(): Limits {
  const plan = option("--plan");
  const limits: Limits = {
    plan: plan === undefined ? undefined : plan === "none" ? null : plan,
    seatLimit: limitOption("--seat-limit"),
    smsDailyLimit: limitOption("--sms-daily-limit"),
    customDomains: customDomainsOption(),
  };
  return Object.fromEntries(Object.entries(limits).filter(([, value]) => value !== undefined)) as Limits;
}

/**
 * The platform service's dependencies for one command: its jobs (the invitation email, the control
 * plane's events) go through a pg-boss producer of its own, inside the service's transaction.
 */
async function withPlatform(fn: (db: Database, deps: PlatformDeps) => Promise<void>) {
  const env = getEnv();
  let boss: PgBoss | undefined;
  try {
    await withDb(async (db) => {
      const deps: PlatformDeps = {
        env,
        cipher: (organizationId) => cipherFromEnv(env).forOrganization(organizationId),
        enqueue: async (tx, key, payload, options) => {
          boss ??= await startBoss(ownerDatabaseUrl(env), "producer");
          await enqueueWith(boss, key, payload, { ...options, db: fromDrizzle(tx, sql) });
        },
      };
      await fn(db, deps);
    });
  } finally {
    await boss?.stop({ graceful: true, close: true });
  }
}

/** The command's positional arguments (after its name, without `--options` and their values). */
function positional(): string[] {
  const args = process.argv.slice(3);
  return args.filter((arg, i) => !arg.startsWith("--") && !VALUED_OPTIONS.has(args[i - 1] ?? ""));
}

const COMMANDS: Record<string, { help: string; run: () => Promise<void> }> = {
  migrate: {
    help: "Apply pending database migrations (safe to run concurrently).",
    run: async () => {
      const pool = new Pool({ connectionString: ownerDatabaseUrl(getEnv()), max: 1 });
      try {
        await runMigrations(pool, process.env.MIGRATIONS_DIR ?? path.join(process.cwd(), "db", "migrations"));
        process.stdout.write("Migrations applied.\n");
      } finally {
        await pool.end();
      }
    },
  },
  "rotate-keys": {
    help: "Re-encrypt stored secrets with ENCRYPTION_KEY (set the old key as ENCRYPTION_KEY_PREVIOUS), and bind values sealed before 0.30 to their organization.",
    run: () =>
      withDb(async (db) => {
        const env = getEnv();
        // Without a previous key it only binds values sealed before 0.30 to their organization (ADR-0023).
        const report = await rotateKeys(db, cipherFromEnv(env));
        let failed = 0;
        for (const [table, r] of Object.entries(report)) {
          process.stdout.write(`${table.padEnd(21)} ${r.reencrypted} of ${r.checked} re-encrypted${r.failed.length ? `, ${r.failed.length} unreadable: ${r.failed.join(", ")}` : ""}\n`);
          failed += r.failed.length;
        }
        if (failed) {
          throw new Error(`${failed} value(s) could not be decrypted with either key. Keep ENCRYPTION_KEY_PREVIOUS until they are fixed or removed.`);
        }
        process.stdout.write(env.ENCRYPTION_KEY_PREVIOUS ? "Done. Remove ENCRYPTION_KEY_PREVIOUS once queued jobs have drained (a few minutes).\n" : "Done.\n");
      }),
  },
  "create-admin": {
    help: "create-admin <email> [--organization <id>]: make an existing account an administrator of its organization.",
    run: () =>
      inOrganization(async (db, organizationId) => {
        const email = positional()[0]?.toLowerCase();
        if (!email) throw new Error("Usage: cli create-admin <email> [--organization <id>]");
        const updated = await db
          .update(user)
          .set({ role: "admin" })
          .where(and(eq(user.organizationId, organizationId), eq(sql`lower(${user.email})`, email)))
          .returning({ id: user.id });
        if (!updated.length) throw new Error(`No account with the email ${email}. Sign up first, then run this again.`);
        process.stdout.write(`${email} is now an administrator.\n`);
      }),
  },
  "reset-two-factor": {
    help: "reset-two-factor <email> [--organization <id>]: turn two-factor sign-in off for an account that lost its app and backup codes (signs it out everywhere).",
    run: () =>
      inOrganization(async (db, organizationId) => {
        const email = positional()[0]?.toLowerCase();
        if (!email) throw new Error("Usage: cli reset-two-factor <email> [--organization <id>]");
        if (!(await resetTwoFactorByEmail(db, email, organizationId))) throw new Error(`No account with the email ${email}.`);
        process.stdout.write(`Two-factor sign-in is off for ${email}, and it is signed out everywhere. They can sign in with their password and set it up again.\n`);
      }),
  },
  "grant-app-role": {
    help: "grant-app-role <role>: give an existing database role the rights of the app role (MULTI_TENANT=true). Run after migrate.",
    run: () =>
      withDb(async (db) => {
        const role = positional()[0];
        if (!role) throw new Error("Usage: cli grant-app-role <role>");
        const owner = ((await db.execute(sql`SELECT current_user AS name`)).rows[0] as { name: string }).name;
        for (const statement of appRoleGrants(role, owner)) await db.execute(sql.raw(statement));
        process.stdout.write(`${role} has the app role's rights. Use it in DATABASE_URL, and ${owner} in DATABASE_OWNER_URL.\n`);
      }),
  },
  "create-organization": {
    help:
      "create-organization <id> <name> [--admin-email <email> [--host <host>] [--plan <plan>] [--seat-limit <n>] [--sms-daily-limit <n>] [--custom-domains yes|no]]: add an organization to the server (MULTI_TENANT=true). With --admin-email, as the platform API does: its primary host ({id}.PLATFORM_BASE_DOMAIN unless --host), sign-ups by invitation only, and an emailed invitation for its first administrator. Without, only the organization: then add-domain.",
    run: async () => {
      const [id, ...words] = positional();
      const name = words.join(" ").trim();
      if (!id || !name) throw new Error("Usage: cli create-organization <id> <name> [--admin-email <email> ...]");
      if (!ORGANIZATION_ID_PATTERN.test(id)) throw new Error("The id is 2 to 63 lower-case letters, digits and dashes.");
      const firstAdminEmail = option("--admin-email");
      if (!firstAdminEmail) {
        await withDb(async (db) => {
          await db.insert(organization).values({ id, slug: id, name, ...limitOptions() });
        });
        process.stdout.write(`Organization ${id} created. Give it a host with add-domain.\n`);
        return;
      }
      await withPlatform(async (db, deps) => {
        const created = await provisionOrganization(db, { slug: id, name, firstAdminEmail, host: option("--host"), ...limitOptions() }, deps);
        process.stdout.write(`Organization ${created.id} created on ${created.primaryHost}. Its first administrator has an invitation by email.\n`);
      });
    },
  },
  "update-organization": {
    help:
      "update-organization <id> [--name <name>] [--plan <plan>|none] [--seat-limit <n>|none] [--sms-daily-limit <n>|none] [--custom-domains yes|no|none] [--status active|suspended|cancelled]: change an organization's name, plan, limits or status. Running servers pick up a status change within a minute.",
    run: async () => {
      const [id] = positional();
      if (!id) throw new Error("Usage: cli update-organization <id> [--name ...] [--plan ...] [--seat-limit ...] [--status ...]");
      const status = option("--status");
      if (status !== undefined && !ORGANIZATION_STATUSES.includes(status as OrganizationStatus)) {
        throw new Error(`--status takes one of ${ORGANIZATION_STATUSES.join(", ")}.`);
      }
      const name = option("--name");
      const patch: OrganizationPatch = {
        ...limitOptions(),
        ...(name !== undefined && { name }),
        ...(status !== undefined && { status: status as OrganizationStatus }),
      };
      if (Object.keys(patch).length === 0) throw new Error("Nothing to change: give at least one option.");
      await withPlatform(async (db, deps) => {
        const { view, previousStatus } = await updateOrganization(db, id, patch, deps);
        const statusNote = view.status !== previousStatus ? ` Status ${previousStatus} -> ${view.status}; servers pick it up within a minute.` : "";
        process.stdout.write(`Organization ${id} updated.${statusNote}\n`);
      });
    },
  },
  "organization-usage": {
    help: "organization-usage <id> [--from <ISO date> --to <ISO date>]: seats in use and bookings made in the period (default: this month, UTC), as JSON.",
    run: () =>
      withDb(async (db) => {
        const [id] = positional();
        if (!id) throw new Error("Usage: cli organization-usage <id> [--from <ISO date> --to <ISO date>]");
        const period = periodFromQuery(option("--from"), option("--to"), Date.now());
        if (typeof period === "string") throw new Error(period);
        process.stdout.write(`${JSON.stringify(await organizationUsage(db, id, period), null, 2)}\n`);
      }),
  },
  "add-domain": {
    help: "add-domain <host> <organization> [--primary] [--custom]: serve an organization on a host (MULTI_TENANT=true). --custom: the organization's own domain, which its plan must allow.",
    run: () =>
      withDb(async (db) => {
        const [host, organizationId] = positional();
        if (!host || !organizationId) throw new Error("Usage: cli add-domain <host> <organization> [--primary] [--custom]");
        const primary = process.argv.includes("--primary");
        const kind = process.argv.includes("--custom") ? "custom" : "subdomain";
        await addOrganizationDomain(db, { host, organizationId, primary, kind });
        process.stdout.write(`${host.toLowerCase()} now serves ${organizationId}${primary ? " (its primary host)" : ""}. Servers pick it up within a minute.\n`);
      }),
  },
};

async function main() {
  const name = process.argv[2];
  const command = name ? COMMANDS[name] : undefined;
  if (!command) {
    const list = Object.entries(COMMANDS).map(([n, c]) => `  ${n.padEnd(20)} ${c.help}`).join("\n");
    process.stdout.write(`Usage: cli <command>\n\nCommands:\n${list}\n`);
    process.exit(name ? 1 : 0);
  }
  await command.run();
}

main().catch((error) => {
  process.stderr.write(`${error instanceof EnvValidationError ? error.message : String(error)}\n`);
  process.exit(1);
});
