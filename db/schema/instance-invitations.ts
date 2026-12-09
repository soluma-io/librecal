import { index, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, userRole } from "./auth";
import { tenantTable } from "./organization";

/**
 * Invitations to the instance (Settings > Users > Invite): an administrator invites an address to
 * create an account, as a member or an admin. Like team invitations, an invitation is addressed to
 * an email and carries no bearer token: it lets that address sign up while sign-ups are
 * invite-only, and it is used up (its role applied) only once the account proves it owns the
 * address. One invitation per address; inviting it again renews it.
 */
export const instanceInvitation = tenantTable(
  "instance_invitation",
  {
    id: text("id").primaryKey(),
    /** Always stored lower-case. */
    email: text("email").notNull(),
    role: userRole("role").notNull().default("user"),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("instance_invitation_email_idx").on(t.organizationId, t.email), index("instance_invitation_expires_idx").on(t.expiresAt)],
);
