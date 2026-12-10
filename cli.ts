/**
 * Operator CLI (`node cli.js <command>` in the image, `npm run db:migrate` locally).
 */
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import { createDatabase, type Database, ownerDatabaseUrl } from "@/db/client";
import { runMigrations } from "@/db/migrate";
import { organization, organizationDomain, user } from "@/db/schema";
import { DEFAULT_ORGANIZATION_ID, ORGANIZATION_ID_PATTERN } from "@/db/schema/organization";
import { createTenantDatabase, runAsTenant } from "@/db/tenant";
import { z } from "zod";
import { resetTwoFactorByEmail } from "@/features/account/server/two-factor";
import { ORG_CLAIM, removeOidcProvider, saveOidcProvider } from "@/features/sso/server/oidc-provider";
import { removeSmtpOverride, saveSmtpOverride } from "@/features/mail/server/smtp-override";
import { cipherFromEnv } from "@/lib/crypto/encryption";
import { rotateKeys } from "@/lib/crypto/rotate";
import { EnvValidationError, getEnv } from "@/lib/env";
import { appRoleGrants } from "@/lib/tenant/app-role";
import { normalizeHost } from "@/lib/tenant/domains";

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

async function inOrganization(fn: (db: Database, organizationId: string) => Promise<void>, organizationId = option("--organization") ?? DEFAULT_ORGANIZATION_ID) {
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
const VALUED_OPTIONS = new Set(["--organization", "--issuer", "--client-id", "--secret-env", "--name", "--scopes", "--required-org", "--host", "--port", "--user", "--password-env", "--from"]);

/** A failed validation as one line per problem. */
function describeInvalid(error: unknown): unknown {
  return error instanceof z.ZodError ? new Error(error.issues.map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`).join("\n")) : error;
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
    help: "create-organization <id> <name>: add an organization to the server (MULTI_TENANT=true). Then add-domain.",
    run: () =>
      withDb(async (db) => {
        const [id, ...words] = positional();
        const name = words.join(" ").trim();
        if (!id || !name) throw new Error("Usage: cli create-organization <id> <name>");
        if (!ORGANIZATION_ID_PATTERN.test(id)) throw new Error("The id is 2 to 63 lower-case letters, digits and dashes.");
        await db.insert(organization).values({ id, slug: id, name });
        process.stdout.write(`Organization ${id} created. Give it a host with add-domain.\n`);
      }),
  },
  "add-domain": {
    help: "add-domain <host> <organization> [--primary]: serve an organization on a host (MULTI_TENANT=true).",
    run: () =>
      withDb(async (db) => {
        const [raw, organizationId] = positional();
        const host = raw ? normalizeHost(raw) : null;
        if (!host || !organizationId) throw new Error("Usage: cli add-domain <host> <organization> [--primary]");
        const primary = process.argv.includes("--primary");
        await db.transaction(async (tx) => {
          if (primary) await tx.update(organizationDomain).set({ isPrimary: false }).where(eq(organizationDomain.organizationId, organizationId));
          await tx.insert(organizationDomain).values({ host, organizationId, isPrimary: primary });
        });
        process.stdout.write(`${host} now serves ${organizationId}${primary ? " (its primary host)" : ""}. Servers pick it up within a minute.\n`);
      }),
  },
  "set-oidc-provider": {
    help: `set-oidc-provider --issuer <url> --client-id <id> --secret-env <VAR> [--name <label>] [--scopes "openid email profile"] [--required-org <id>] [--oidc-only] [--organization <id>]: the identity provider an organization signs in through. The secret is read from the named environment variable. --required-org admits only that organization of the provider (${ORG_CLAIM}).`,
    run: () =>
      inOrganization(async (db, organizationId) => {
        const issuer = option("--issuer");
        const clientId = option("--client-id");
        const secretEnv = option("--secret-env");
        if (!issuer || !clientId || !secretEnv) throw new Error("Usage: cli set-oidc-provider --issuer <url> --client-id <id> --secret-env <VAR> [--organization <id>]");
        const clientSecret = process.env[secretEnv];
        if (!clientSecret) throw new Error(`The environment variable ${secretEnv} is empty.`);
        await saveOidcProvider(db, getEnv(), organizationId, {
          issuer,
          clientId,
          clientSecret,
          name: option("--name"),
          scopes: option("--scopes")?.split(/\s+/).filter(Boolean),
          requiredOrgClaim: option("--required-org") ?? null,
          oidcOnly: process.argv.includes("--oidc-only"),
        });
        process.stdout.write(`${organizationId} signs in through ${issuer}. Register https://<each of its hosts>/api/auth/callback/oidc as a redirect URI at the provider. Servers pick it up within a minute.\n`);
      }),
  },
  "remove-oidc-provider": {
    help: "remove-oidc-provider [--organization <id>]: remove an organization's identity provider (default falls back to OIDC_*).",
    run: () =>
      inOrganization(async (db, organizationId) => {
        const removed = await removeOidcProvider(db, organizationId);
        process.stdout.write(removed ? `${organizationId}'s identity provider is removed. Servers drop it within a minute.\n` : `${organizationId} has no identity provider row.\n`);
      }),
  },
  "set-smtp": {
    help: "set-smtp <organization> --host <host> --port <port> [--secure] [--user <user> --password-env <VAR>] --from <address>: send an organization's email through its own SMTP server (MULTI_TENANT=true). The password is read from the environment variable VAR.",
    run: async () => {
      const usage = "Usage: cli set-smtp <organization> --host <host> --port <port> [--secure] [--user <user> --password-env <VAR>] --from <address>";
      const organizationId = positional()[0];
      if (!organizationId) throw new Error(usage);
      if (!getEnv().MULTI_TENANT) throw new Error("set-smtp is for a server with several organizations (MULTI_TENANT=true). A server with one sends through SMTP_*.");
      const user = option("--user");
      const passwordVar = option("--password-env");
      if (user && !passwordVar) throw new Error(`--user needs --password-env <VAR>, the environment variable that holds the password.\n${usage}`);
      const password = passwordVar ? process.env[passwordVar] : undefined;
      if (passwordVar && !password) throw new Error(`The environment variable ${passwordVar} is not set.`);
      await inOrganization(async (db) => {
        const input = { host: option("--host") ?? "", port: option("--port") ?? "", secure: process.argv.includes("--secure"), user, password, from: option("--from") ?? "" };
        let saved;
        try {
          saved = await saveSmtpOverride(db, cipherFromEnv(getEnv()), organizationId, input);
        } catch (error) {
          throw describeInvalid(error);
        }
        process.stdout.write(`${organizationId} now sends email through ${saved.host}:${saved.port} from ${saved.from}. Workers pick it up within a minute.\n`);
      }, organizationId);
    },
  },
  "remove-smtp": {
    help: "remove-smtp <organization>: send an organization's email through the server's SMTP_* again.",
    run: async () => {
      const organizationId = positional()[0];
      if (!organizationId) throw new Error("Usage: cli remove-smtp <organization>");
      await inOrganization(async (db) => {
        const removed = await removeSmtpOverride(db, organizationId);
        process.stdout.write(removed ? `${organizationId} sends email through the server's SMTP again. Workers pick it up within a minute.\n` : `${organizationId} had no SMTP server of its own.\n`);
      }, organizationId);
    },
  },
};

async function main() {
  const name = process.argv[2];
  const command = name ? COMMANDS[name] : undefined;
  if (!command) {
    const list = Object.entries(COMMANDS).map(([n, c]) => `  ${n.padEnd(18)} ${c.help}`).join("\n");
    process.stdout.write(`Usage: cli <command>\n\nCommands:\n${list}\n`);
    process.exit(name ? 1 : 0);
  }
  await command.run();
}

main().catch((error) => {
  process.stderr.write(`${error instanceof EnvValidationError ? error.message : String(error)}\n`);
  process.exit(1);
});
