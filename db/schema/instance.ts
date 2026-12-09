import { sql } from "drizzle-orm";
import { boolean, check, customType, integer, jsonb, pgEnum, primaryKey, smallint, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { themePreference } from "./profile";
import { tenantTable } from "./organization";

export const signupModeEnum = pgEnum("signup_mode", ["open", "invite_only", "disabled"]);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/**
 * Palette overrides per color scheme and the neutral base (features/instance/theme/neutrals.ts);
 * validated by features/instance/schemas.ts before saving.
 */
export type ThemePalette = { primary?: string; highlight?: string; background?: string; surface?: string; sidebar?: string };
export type NeutralBase = "slate" | "gray" | "zinc" | "neutral" | "stone";
export type InstanceTheme = { light?: ThemePalette; dark?: ThemePalette; neutral?: NeutralBase };

/**
 * Instance-wide branding and platform settings (ADM-009, ADM-011). A single row (id = 1); every
 * column is nullable and null means "use the built-in default" (features/instance/defaults.ts),
 * so an empty table behaves exactly like an instance that was never customized.
 */
export const instanceSettings = tenantTable(
  "instance_settings",
  {
    id: smallint("id").notNull().default(1),
    // Branding
    appName: text("app_name"),
    description: text("description"),
    hidePoweredBy: boolean("hide_powered_by").notNull().default(false),
    hideSourceLink: boolean("hide_source_link").notNull().default(false),
    // Theme
    theme: jsonb("theme").$type<InstanceTheme>(),
    radius: text("radius"),
    defaultTheme: themePreference("default_theme"),
    // Email
    emailFooterText: text("email_footer_text"),
    emailButtonColor: text("email_button_color"),
    // Platform
    signupMode: signupModeEnum("signup_mode"),
    landingHeadline: text("landing_headline"),
    landingBody: text("landing_body"),
    loginMessage: text("login_message"),
    oauthGoogleHidden: boolean("oauth_google_hidden").notNull().default(false),
    oauthMicrosoftHidden: boolean("oauth_microsoft_hidden").notNull().default(false),
    defaultTimeZone: text("default_time_zone"),
    defaultWeekStart: smallint("default_week_start"),
    defaultTimeFormat: smallint("default_time_format"),
    defaultLocale: text("default_locale"),
    requireTwoFactor: boolean("require_two_factor").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  },
  // One row per organization (ADR-0023).
  (t) => [primaryKey({ name: "instance_settings_pkey", columns: [t.organizationId, t.id] }), check("instance_settings_singleton", sql`${t.id} = 1`)],
);

export const instanceAssetKind = pgEnum("instance_asset_kind", ["logo", "logo_dark", "favicon", "apple_icon"]);

/** Uploaded branding images, stored in PostgreSQL so every replica serves the same bytes (ADR-0007). */
export const instanceAsset = tenantTable("instance_asset", {
  kind: instanceAssetKind("kind").notNull(),
  bytes: bytea("bytes").notNull(),
  mimeType: text("mime_type").notNull(),
  sha256: text("sha256").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
},
  (t) => [primaryKey({ name: "instance_asset_pkey", columns: [t.organizationId, t.kind] })],
);
