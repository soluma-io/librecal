import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, organizationIdDefault, tenantPolicy } from "./organization";
import { user } from "./auth";
import type { PeriodLimits } from "./scheduling";

/** M4 teams (TEAM-001…003): teams, accepted memberships and pending email invitations. */

export const team = pgTable(
  "team",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .default(organizationIdDefault)
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Public page at /team/{slug}; unique per organization. */
    slug: text("slug").notNull(),
    logoUrl: text("logo_url"),
    /** Private teams are hidden from the public team page. */
    isPrivate: boolean("is_private").notNull().default(false),
    brandColor: text("brand_color"),
    /** TEAM-017: limits on each host across all of the team's event types. */
    bookingLimits: jsonb("booking_limits").$type<PeriodLimits>().notNull().default({}),
    durationLimits: jsonb("duration_limits").$type<PeriodLimits>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("team_organization_slug_key").on(t.organizationId, t.slug),
    unique("team_organization_id_key").on(t.organizationId, t.id),
    tenantPolicy(),
  ],
);

/** Accepted members only; invitations live in `team_invitation` until accepted. */
export const membership = pgTable(
  "membership",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Runs how the team works (event types, schedules, limits, bookings); assigned by an admin. */
    isManager: boolean("is_manager").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index("membership_user_idx").on(t.userId)],
);

/**
 * TEAM-002: an invitation is addressed to an email. Only a signed-in user whose *verified* email
 * matches can accept it, so no bearer token is needed (the email only links to the dashboard).
 */
export const teamInvitation = pgTable(
  "team_invitation",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    /** Always stored lower-case. */
    email: text("email").notNull(),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("team_invitation_team_email_idx").on(t.teamId, t.email),
    index("team_invitation_email_idx").on(t.email),
  ],
);

/** Shareable invite link: whoever opens it while signed in joins as a team member, until it expires or runs out. */
export const teamInviteLink = pgTable(
  "team_invite_link",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    /** Encrypted token, so admins can copy the link again. */
    encryptedToken: text("encrypted_token").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("team_invite_link_team_idx").on(t.teamId),
    check("team_invite_link_uses", sql`${t.uses} >= 0 AND (${t.maxUses} IS NULL OR ${t.maxUses} BETWEEN 1 AND 1000)`),
  ],
);
