import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgEnum, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { tenantTable } from "./organization";

/**
 * Administration and security (ADM-010 audit log, blocklist, SAML single sign-on, delegation
 * credentials). See ADR-0017 for the audit log and ADR-0020 for SAML and delegation.
 */

/**
 * ADM-010: one row per security-relevant event. Append-only: a trigger in the migration refuses
 * UPDATE and DELETE, so the actor is a snapshot (id and label, no foreign key) that survives the
 * person's deletion. `impersonator_id` is set when an admin acted while impersonating the actor.
 */
export const auditEvent = tenantTable(
  "audit_event",
  {
    id: text("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** Dotted action name, e.g. `auth.sign_in`, `user.role_changed`, `app.revoked`. */
    action: text("action").notNull(),
    /** Who did it; null for the system. Not a foreign key (the row outlives the person). */
    actorId: text("actor_id"),
    /** The actor's name and email when it happened. */
    actorLabel: text("actor_label"),
    /** The admin behind an impersonated session, when there was one. */
    impersonatorId: text("impersonator_id"),
    /** What it was done to: `user`, `team`, `booking`, `app`, `blocklist`, `sso_provider`, … */
    targetType: text("target_type"),
    targetId: text("target_id"),
    /** A readable snapshot of the target (a name or an email). */
    targetLabel: text("target_label"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    /** Action-specific detail; never secrets. */
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    index("audit_event_at_idx").on(t.at.desc(), t.id.desc()),
    index("audit_event_action_at_idx").on(t.action, t.at.desc()),
    index("audit_event_actor_at_idx").on(t.actorId, t.at.desc()),
    index("audit_event_target_idx").on(t.targetType, t.targetId),
  ],
);

export type AuditEventRow = typeof auditEvent.$inferSelect;

export const blocklistKind = pgEnum("blocklist_kind", ["email", "domain"]);

/** An email address or a domain that may not book anyone on this server, stored lower case. */
export const blocklistEntry = tenantTable(
  "blocklist_entry",
  {
    id: text("id").primaryKey(),
    kind: blocklistKind("kind").notNull(),
    value: text("value").notNull(),
    /** Shown to admins only, never to the booker. */
    reason: text("reason"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("blocklist_entry_kind_value_uq").on(t.organizationId, t.kind, t.value)],
);

export type BlocklistEntryRow = typeof blocklistEntry.$inferSelect;

/**
 * `@better-auth/sso` providers (SAML 2.0 and OIDC by email domain). Property names follow the
 * plugin's fields; the configs are the plugin's JSON strings.
 */
export const ssoProvider = tenantTable(
  "sso_provider",
  {
    id: text("id").primaryKey(),
    issuer: text("issuer").notNull(),
    oidcConfig: text("oidc_config"),
    samlConfig: text("saml_config"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    providerId: text("provider_id").notNull(),
    /**
     * The plugin's own `organizationId` (its organization plugin, not used here), mapped in
     * lib/auth/auth.ts so `organization_id` is the tenant column like everywhere else.
     */
    ssoOrganizationId: text("sso_organization_id"),
    /** Email domain(s) this provider signs in, comma-separated as the plugin stores them. */
    domain: text("domain").notNull(),
    /** Meetpad: shown on the sign-in page. */
    name: text("name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("sso_provider_organization_id_provider_id_key").on(t.organizationId, t.providerId), index("sso_provider_domain_idx").on(t.domain)],
);

export const delegationProvider = pgEnum("delegation_provider", ["google", "microsoft"]);

/**
 * Domain-wide delegation: one service account (Google Workspace) or app-only registration
 * (Microsoft 365) that reads and writes the calendars of everyone whose email is in `domain`,
 * without each person connecting. `encrypted_payload` holds the key (AES-256-GCM, row id as
 * associated data, like `credential`).
 */
export const delegationCredential = tenantTable(
  "delegation_credential",
  {
    id: text("id").primaryKey(),
    provider: delegationProvider("provider").notNull(),
    /** Lower-case email domain, e.g. `example.com`. */
    domain: text("domain").notNull(),
    /** Not secret: the service account's email or the Microsoft app's client id, for display. */
    clientLabel: text("client_label").notNull(),
    encryptedPayload: text("encrypted_payload").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("delegation_credential_provider_domain_uq").on(t.organizationId, t.provider, t.domain), index("delegation_credential_domain_idx").on(t.domain).where(sql`${t.enabled}`)],
);

export type DelegationCredentialRow = typeof delegationCredential.$inferSelect;
