import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * Personal API keys and the apps they belong to (API-006, API-007), the sign-in flow that hands an
 * app a key without the person copying it (API-013), and the meeting rooms made through the API
 * (INT-018). Keys are stored hashed; the full key is shown once (to the app that asked for it).
 */

export const apiKey = pgTable(
  "api_key",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Who uses it, e.g. the app that connected ("Soluma Mail"). */
    name: text("name").notNull(),
    /** Shown in lists so a key can be recognised: `oc_live_<prefix>`. */
    prefix: text("prefix").notNull(),
    /** SHA-256 of the full key. */
    keyHash: text("key_hash").notNull(),
    scopes: text("scopes").array().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_key_hash_idx").on(t.keyHash), index("api_key_user_idx").on(t.userId)],
);

export const apiConnectStatus = pgEnum("api_connect_status", ["pending", "approved", "denied"]);

/**
 * An app an admin installed: it acts for people through the API with its scopes, never with
 * admin rights. Only the SHA-256 of its secret is stored; the secret is shown once.
 */
export const app = pgTable("app", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** SHA-256 of the secret in `lc_app_<id>_<secret>`. */
  secretHash: text("secret_hash").notNull(),
  scopes: text("scopes").array().notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** When an app last acted for a person; written at most once a minute. */
export const appUsage = pgTable(
  "app_usage",
  {
    appId: text("app_id")
      .notNull()
      .references(() => app.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.userId] })],
);

/** One row per write an app made for a person; pruned after 90 days. */
export const appRequest = pgTable(
  "app_request",
  {
    id: text("id").primaryKey(),
    appId: text("app_id")
      .notNull()
      .references(() => app.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    path: text("path").notNull(),
    status: integer("status").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("app_request_app_at_idx").on(t.appId, t.at)],
);

/**
 * One "connect an app" request (API-013), like Nextcloud's Login Flow v2: the app gets a poll
 * token and a link; the person opens the link signed in and allows or denies; the app's next
 * poll receives a new key once. Rows live 20 minutes.
 */
export const apiConnect = pgTable(
  "api_connect",
  {
    id: text("id").primaryKey(),
    /** SHA-256 of the token in the link the person opens. */
    loginTokenHash: text("login_token_hash").notNull(),
    /** SHA-256 of the token only the app holds. */
    pollTokenHash: text("poll_token_hash").notNull(),
    appName: text("app_name").notNull(),
    scopes: text("scopes").array().notNull(),
    status: apiConnectStatus("status").notNull().default("pending"),
    /** Who allowed it; set with status "approved". */
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_connect_login_idx").on(t.loginTokenHash), uniqueIndex("api_connect_poll_idx").on(t.pollTokenHash)],
);

/**
 * A room on the own meeting server (INT-016) that a person made through the API, not for a
 * booking (INT-018): an instant meeting, or one for an event in their own calendar.
 */
export const apiMeeting = pgTable(
  "api_meeting",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The meeting server's room id; also the id in API paths. */
    roomId: text("room_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_meeting_room_idx").on(t.roomId), index("api_meeting_user_end_idx").on(t.userId, t.endAt).where(sql`${t.cancelledAt} IS NULL`)],
);

/**
 * One `Idempotency-Key` per person, route and key (API-011): a replay within 24 hours gets the
 * stored answer, a different body under the same key is refused. `status` is null while the first
 * request still runs (a short lease in `expires_at`).
 */
export const apiIdempotency = pgTable(
  "api_idempotency",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The app that sent the request, when it came through one; part of the unique key. */
    appId: text("app_id").references(() => app.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    /** Method and concrete path, e.g. `POST /api/v1/bookings/<uid>/reschedule`. */
    route: text("route").notNull(),
    /** SHA-256 hex of the canonical JSON body. */
    requestHash: text("request_hash").notNull(),
    status: integer("status"),
    response: jsonb("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("api_idempotency_key_idx").on(t.userId, sql`coalesce(${t.appId}, '')`, t.route, t.key),
    index("api_idempotency_expires_idx").on(t.expiresAt),
    check("api_idempotency_key_length", sql`length(${t.key}) BETWEEN 1 AND 255`),
  ],
);
