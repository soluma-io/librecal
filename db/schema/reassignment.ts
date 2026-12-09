import { index, pgEnum, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { booking } from "./scheduling";
import { tenantTable } from "./organization";

/** TEAM-011: every change of a booking's organizer, for the booking page, insights and audit. */
export const reassignmentKind = pgEnum("reassignment_kind", ["manual", "automatic", "member_removed"]);

export const bookingReassignment = tenantTable(
  "booking_reassignment",
  {
    id: text("id").primaryKey(),
    bookingId: text("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
    fromUserId: text("from_user_id").references(() => user.id, { onDelete: "set null" }),
    toUserId: text("to_user_id").references(() => user.id, { onDelete: "set null" }),
    /** null = the system (member removal). */
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    kind: reassignmentKind("kind").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("booking_reassignment_booking_idx").on(t.bookingId), index("booking_reassignment_to_idx").on(t.toUserId, t.createdAt)],
);

export type BookingReassignmentRow = typeof bookingReassignment.$inferSelect;
