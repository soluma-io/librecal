import { boolean, customType, integer, jsonb, pgEnum, primaryKey, smallint, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { themePreference } from "./profile";
import { tenantTable } from "./organization";

export const signupModeEnum = pgEnum("signup_mode", ["open", "invite_only", "disabled"]);
export const captchaModeEnum = pgEnum("captcha_mode", ["off", "altcha"]);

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
 * An organization's branding and platform settings (ADM-009, ADM-011, ADR-0023). One row per
 * organization; every column is nullable and null means "use the default" (the built-in one in
 * features/instance/defaults.ts, or the environment variable for the settings that have one), so
 * an organization without a row behaves exactly like one that was never customized.
 */
export const organizationSettings = tenantTable(
  "organization_settings",
  {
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
    /** null: SIGNUP_MODE decides. */
    signupMode: signupModeEnum("signup_mode"),
    /** null: CAPTCHA decides. */
    captcha: captchaModeEnum("captcha"),
    /** Who may embed booking pages (EMB-005), as EMBED_ALLOWED_ORIGINS reads it; null: that variable decides. */
    embedAllowedOrigins: text("embed_allowed_origins"),
    /** Sign-in only through the identity provider (AUTH-007); null: OIDC_ONLY decides. */
    oidcOnly: boolean("oidc_only"),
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
  (t) => [primaryKey({ name: "organization_settings_pkey", columns: [t.organizationId] })],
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
