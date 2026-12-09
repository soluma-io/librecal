import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { membership, team } from "./teams";
import { tenantTable } from "./organization";

/** Member attributes (ADR-0015): team-owned attributes, their options and per-member values. */

export const attributeType = pgEnum("attribute_type", ["text", "number", "single_select", "multi_select"]);

export type AttributeOperator = "in" | "not_in" | "equals" | "not_equals" | "contains" | "gt" | "lt";
/** Where a condition's value comes from: fixed options or text, or the answer to a form field. */
export type AttributeValueSource =
  | { kind: "options"; optionIds: string[] }
  | { kind: "text"; value: string }
  | { kind: "field"; fieldKey: string };
export type AttributeCondition = { attributeId: string; operator: AttributeOperator; value: AttributeValueSource };
export type AttributeFilter = { match: "all" | "any"; conditions: AttributeCondition[] };

export const attribute = tenantTable(
  "attribute",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    type: attributeType("type").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("attribute_team_slug_idx").on(t.teamId, t.slug),
    check("attribute_slug_format", sql`${t.slug} ~ '^[a-z][a-z0-9_]{0,39}$'`),
  ],
);

export const attributeOption = tenantTable(
  "attribute_option",
  {
    id: text("id").primaryKey(),
    attributeId: text("attribute_id")
      .notNull()
      .references(() => attribute.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    uniqueIndex("attribute_option_value_idx").on(t.attributeId, sql`lower(${t.value})`),
    check("attribute_option_value_length", sql`char_length(${t.value}) <= 100`),
  ],
);

export const memberAttribute = tenantTable(
  "member_attribute",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id").notNull(),
    userId: text("user_id").notNull(),
    attributeId: text("attribute_id")
      .notNull()
      .references(() => attribute.id, { onDelete: "cascade" }),
    optionId: text("option_id").references(() => attributeOption.id, { onDelete: "cascade" }),
    /** For `text` and `number` attributes; null when `optionId` is set. */
    value: text("value"),
    weight: integer("weight"),
  },
  (t) => [
    foreignKey({
      columns: [t.organizationId, t.teamId, t.userId],
      foreignColumns: [membership.organizationId, membership.teamId, membership.userId],
      name: "member_attribute_membership_fk",
    }).onDelete("cascade"),
    check("member_attribute_one_value", sql`num_nonnulls(${t.optionId}, ${t.value}) = 1`),
    check("member_attribute_weight_range", sql`${t.weight} IS NULL OR ${t.weight} BETWEEN 1 AND 1000`),
    uniqueIndex("member_attribute_option_idx")
      .on(t.attributeId, t.userId, t.optionId)
      .where(sql`${t.optionId} IS NOT NULL`),
    uniqueIndex("member_attribute_value_idx")
      .on(t.attributeId, t.userId)
      .where(sql`${t.optionId} IS NULL`),
    index("member_attribute_team_user_idx").on(t.teamId, t.userId),
  ],
);
