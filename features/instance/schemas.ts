import { z } from "zod";
import type { InstanceTheme, NeutralBase, ThemePalette } from "@/db/schema";
import { TIME_FORMATS, WEEK_STARTS } from "@/features/settings/schemas";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { parseEmbedAllowedOrigins } from "@/lib/security/csp";
import { CAPTCHA_MODES, RADII } from "./defaults";
import { contrastRatio, HEX_COLOR, TEXT_CONTRAST, UI_CONTRAST } from "./theme/contrast";
import { NEUTRAL_BASES, neutralTokens, type Scheme, SCHEMES, unreadableSurfaces } from "./theme/neutrals";

/** Checkbox: "on" when ticked, absent otherwise. */
const checkbox = z
  .union([z.literal("on"), z.boolean()])
  .optional()
  .transform((v) => v === "on" || v === true);

/** Optional text: blank means "use the default" (stored as null). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const optionalColor = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || HEX_COLOR.test(v), "Use a #rrggbb color");

const optionalChoice = <T extends number>(values: readonly T[]) =>
  z
    .string()
    .optional()
    .transform((v) => (v && v !== "default" ? Number(v) : null))
    .refine((v): v is T | null => v === null || values.includes(v as T), "Unsupported value");

const SUPPORTED_TIME_ZONES = new Set([...Intl.supportedValuesOf("timeZone"), "UTC"]);

export const brandingSchema = z.object({
  appName: z
    .string()
    .trim()
    .min(1, "App name is required")
    .max(60, "At most 60 characters")
    .refine((v) => !/[\r\n]/.test(v), "Use a single line"),
  description: optionalText(200),
  hidePoweredBy: checkbox,
  hideSourceLink: checkbox,
});
export type BrandingInput = z.infer<typeof brandingSchema>;

/** The theme form's color fields per scheme and palette key. */
const PALETTE_FIELDS = {
  light: { primary: "lightPrimary", highlight: "lightHighlight", background: "lightBackground", surface: "lightSurface", sidebar: "lightSidebar" },
  dark: { primary: "darkPrimary", highlight: "darkHighlight", background: "darkBackground", surface: "darkSurface", sidebar: "darkSidebar" },
} as const satisfies Record<Scheme, Record<keyof ThemePalette, string>>;

const themeFields = z.object({
  neutral: z
    .string()
    .optional()
    .transform((v) => (v && v !== "default" ? v : null))
    .refine((v): v is NeutralBase | null => v === null || (NEUTRAL_BASES as readonly string[]).includes(v), "Unsupported neutral base"),
  lightPrimary: optionalColor,
  lightHighlight: optionalColor,
  lightBackground: optionalColor,
  lightSurface: optionalColor,
  lightSidebar: optionalColor,
  darkPrimary: optionalColor,
  darkHighlight: optionalColor,
  darkBackground: optionalColor,
  darkSurface: optionalColor,
  darkSidebar: optionalColor,
  radius: z
    .string()
    .optional()
    .transform((v) => (v && v !== "default" ? v : null))
    .refine((v): v is (typeof RADII)[number] | null => v === null || (RADII as readonly string[]).includes(v), "Unsupported radius"),
  defaultTheme: z.enum(["system", "light", "dark"]),
});

/** The stored theme holds the filled fields only: a blank field means the built-in default. */
function toTheme(v: z.infer<typeof themeFields>): InstanceTheme {
  const palette = (scheme: Scheme): ThemePalette | undefined => {
    const entries = Object.entries(PALETTE_FIELDS[scheme]).flatMap(([key, field]) => (v[field] ? [[key, v[field]]] : []));
    return entries.length ? Object.fromEntries(entries) : undefined;
  };
  const light = palette("light");
  const dark = palette("dark");
  return { ...(v.neutral && { neutral: v.neutral }), ...(light && { light }), ...(dark && { dark }) };
}

export const themeSchema = themeFields
  .superRefine((value, ctx) => {
    const theme = toTheme(value);
    for (const scheme of SCHEMES) {
      const fields = PALETTE_FIELDS[scheme];
      const tokens = neutralTokens(theme, scheme);
      // Text must read on the page, cards and the sidebar (WCAG 1.4.3, NFR-008). Muted text and
      // links are derived for the new surfaces; body, error and confirmation text are not. Without
      // its own color the sidebar is the cards, and without a surface color dark cards follow the page.
      const unreadable = unreadableSurfaces(tokens, scheme).map((surface) =>
        surface === "sidebar" && value[fields.sidebar]
          ? fields.sidebar
          : surface !== "background" && value[fields.surface]
            ? fields.surface
            : value[fields.background]
              ? fields.background
              : "neutral",
      );
      for (const field of new Set(unreadable)) {
        ctx.addIssue({ code: "custom", path: [field], message: `Too close to the text colors (needs ${TEXT_CONTRAST}:1 contrast)` });
      }
      // Buttons, badges and focus rings must stand out from the page, cards and a sidebar of its
      // own color (WCAG 1.4.11, NFR-008). Their text color is derived, so it always reads (see
      // readableForeground).
      const surfaces = [
        ["background", tokens.background],
        ["surface", tokens.card],
        ...(value[fields.sidebar] ? [["sidebar", tokens.sidebar] as const] : []),
      ] as const;
      for (const field of [fields.primary, fields.highlight]) {
        const color = value[field];
        if (!color || !HEX_COLOR.test(color)) continue;
        const near = surfaces.find(([, surface]) => contrastRatio(color, surface) < UI_CONTRAST)?.[0];
        if (near) {
          ctx.addIssue({ code: "custom", path: [field], message: `Too close to the ${scheme} ${near} (needs ${UI_CONTRAST}:1 contrast)` });
        }
      }
    }
  })
  .transform((v) => ({ theme: toTheme(v), radius: v.radius, defaultTheme: v.defaultTheme }));
export type ThemeInput = z.infer<typeof themeSchema>;

export const emailSchema = z.object({
  emailFooterText: optionalText(300),
  emailButtonColor: optionalColor.refine(
    (v) => v === null || !HEX_COLOR.test(v) || contrastRatio(v, "#ffffff") >= UI_CONTRAST,
    `Too light for a button on a white email (needs ${UI_CONTRAST}:1 contrast)`,
  ),
});
export type EmailInput = z.infer<typeof emailSchema>;

export const platformSchema = z.object({
  signupMode: z
    .enum(["env", "open", "invite_only", "disabled"])
    .transform((v) => (v === "env" ? null : v)),
  landingHeadline: optionalText(120),
  landingBody: optionalText(600),
  loginMessage: optionalText(300),
  oauthGoogleHidden: checkbox,
  oauthMicrosoftHidden: checkbox,
  defaultTimeZone: z
    .string()
    .optional()
    .transform((v) => (v && v !== "default" ? v : null))
    .refine((v) => v === null || SUPPORTED_TIME_ZONES.has(v), "Unknown time zone"),
  defaultWeekStart: optionalChoice(WEEK_STARTS),
  defaultTimeFormat: optionalChoice(TIME_FORMATS),
  defaultLocale: z
    .string()
    .optional()
    .transform((v) => (v && v !== "default" ? v : null))
    .refine((v) => v === null || isLocale(v), "Unsupported language")
    .transform((v) => v as Locale | null),
});
export type PlatformInput = z.infer<typeof platformSchema>;

/** Branding's General tab: the home page text and the sign-in notice, saved without the sign-up fields. */
export const homePageSchema = platformSchema.pick({ landingHeadline: true, landingBody: true, loginMessage: true });

function embedOriginsParse(value: string): boolean {
  try {
    parseEmbedAllowedOrigins(value);
    return true;
  } catch {
    return false;
  }
}

/** "env" (the server's variable decides) is stored as null. */
const ENV_CHOICE = "env";

/**
 * Settings > Access: who may make an account, the sign-in buttons, and the settings that are
 * server variables as well (ADR-0023, Stage 3): the booking check (CAPTCHA), sign-in through the
 * identity provider only (OIDC_ONLY) and the embed allow-list (EMBED_ALLOWED_ORIGINS). Each
 * stored null means the variable decides. OIDC-only is left out when the server has no identity
 * provider (the field is not shown), and the action refuses turning it on then.
 */
export const accessSchema = platformSchema
  .pick({
    signupMode: true,
    oauthGoogleHidden: true,
    oauthMicrosoftHidden: true,
  })
  .extend({
    captcha: z
      .enum([ENV_CHOICE, ...CAPTCHA_MODES])
      .optional()
      .transform((v) => (v === ENV_CHOICE ? null : v)),
    oidcOnly: z
      .enum([ENV_CHOICE, "on", "off"])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === ENV_CHOICE ? null : v === "on")),
    // Blank: the server's list. Validated by the parser the proxy uses, so a stored list always parses.
    embedAllowedOrigins: z
      .string()
      .trim()
      .max(2000, "At most 2000 characters")
      .optional()
      .transform((v) => (v === undefined ? undefined : v || null))
      .refine((v) => !v || embedOriginsParse(v), "Use origins like https://example.com, separated by spaces"),
  });
export type AccessInput = z.infer<typeof accessSchema>;

/** Settings > General: what a new account starts with (language, time zone, week start, clock). */
export const defaultsSchema = platformSchema.pick({
  defaultLocale: true,
  defaultTimeZone: true,
  defaultWeekStart: true,
  defaultTimeFormat: true,
});

/** Settings > Access, Two-factor: whether every member must set up two-factor sign-in. */
export const securitySchema = z.object({ requireTwoFactor: checkbox });
export type SecurityInput = z.infer<typeof securitySchema>;
