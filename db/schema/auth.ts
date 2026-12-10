import { bigint, boolean, index, integer, pgEnum, pgTable, smallint, text, timestamp, unique } from "drizzle-orm/pg-core";
import { tenantTable } from "./organization";

/**
 * Better Auth tables (ADR-0004). Property names follow Better Auth's field names; columns are
 * snake_case. Extra user columns are declared as `additionalFields` in lib/auth/auth.ts.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const userRole = pgEnum("user_role", ["user", "admin"]);

/** Whether a member lets admins sign in as them: never, to look only, or to make changes too. */
export const impersonationConsent = pgEnum("impersonation_consent", ["none", "read", "write"]);

export const user = tenantTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  username: text("username"),
  timeZone: text("time_zone").notNull().default("UTC"),
  locale: text("locale").notNull().default("en"),
  weekStart: smallint("week_start").notNull().default(1),
  timeFormat: smallint("time_format").notNull().default(24),
  role: userRole("role").notNull().default("user"),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  /** Better Auth two-factor plugin. */
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  /** The member's opt-in to impersonation by an admin. */
  impersonationConsent: impersonationConsent("impersonation_consent").notNull().default("none"),
  ...timestamps,
},
  // An account per organization (ADR-0023): the same address or username may exist once in each.
  // Migration 0039 also keeps the case-insensitive indexes per organization.
  (t) => [unique("user_organization_id_email_key").on(t.organizationId, t.email), unique("user_organization_id_username_key").on(t.organizationId, t.username)],
);

/** Better Auth two-factor plugin: TOTP secret and backup codes, sealed by the plugin. */
export const twoFactor = tenantTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [index("two_factor_user_id_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)],
);

export const session = tenantTable(
  "session",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /** The admin signed in as this session's user (impersonation); null for a normal session. */
    impersonatedBy: text("impersonated_by").references(() => user.id, { onDelete: "cascade" }),
    /** An impersonation session may change things only when this is true (and the member allowed it). */
    impersonationWrite: boolean("impersonation_write").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = tenantTable(
  "account",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = tenantTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/** Better Auth database-backed rate limiter storage (AUTH-004). */
export const rateLimit = tenantTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
},
  (t) => [unique("rate_limit_organization_id_key_key").on(t.organizationId, t.key)],
);

/**
 * Server-wide counters for the public endpoints' per-address limits (ADR-0023). `rate_limit` counts
 * per organization; this table counts one client address across every organization on the server,
 * so a client can't multiply its allowance by spreading over many organizations' hosts. It holds
 * no tenant data: keys are a limit name and an address.
 */
export const ipRateLimit = pgTable("ip_rate_limit", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});
