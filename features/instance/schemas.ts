import { z } from "zod";
import type { InstanceTheme, NeutralBase, ThemePalette } from "@/db/schema";
import { TIME_FORMATS, WEEK_STARTS } from "@/features/settings/schemas";
import { RADII } from "./defaults";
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
  light: { primary: "lightPrimary", highlight: "lightHighlight", background: "lightBackground", surface: "lightSurface" },
  dark: { primary: "darkPrimary", highlight: "darkHighlight", background: "darkBackground", surface: "darkSurface" },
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
  darkPrimary: optionalColor,
  darkHighlight: optionalColor,
  darkBackground: optionalColor,
  darkSurface: optionalColor,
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
      // Text must read on the page and on cards (WCAG 1.4.3, NFR-008). Muted text and links are
      // derived for the new surfaces; body, error and confirmation text are not.
      const unreadable = unreadableSurfaces(tokens, scheme).map((surface) =>
        surface === "card" && value[fields.surface] ? fields.surface : value[fields.background] ? fields.background : "neutral",
      );
      for (const field of new Set(unreadable)) {
        ctx.addIssue({ code: "custom", path: [field], message: `Too close to the text colors (needs ${TEXT_CONTRAST}:1 contrast)` });
      }
      // Buttons and focus rings must stand out from the page and from cards (WCAG 1.4.11,
      // NFR-008). Their text color is derived, so it always reads (see readableForeground).
      for (const field of [fields.primary, fields.highlight]) {
        const color = value[field];
        if (!color || !HEX_COLOR.test(color)) continue;
        const near =
          contrastRatio(color, tokens.background) < UI_CONTRAST ? "background" : contrastRatio(color, tokens.card) < UI_CONTRAST ? "surface" : null;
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
});
export type PlatformInput = z.infer<typeof platformSchema>;
