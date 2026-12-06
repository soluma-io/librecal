"use client";

import { ColorSetting, SelectSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import type { InstanceTheme, NeutralBase } from "@/db/schema";
import { cn } from "@/lib/cn";
import type { ResolvedSettings } from "../defaults";
import { saveThemeAction } from "../server/actions";
import { contrastRatio, HEX_COLOR, readableForeground, TEXT_CONTRAST, UI_CONTRAST } from "../theme/contrast";
import { textShade } from "../theme/css";
import { ACCENT_TEXT, type Neutrals, neutralBase, neutralTokens, type Scheme } from "../theme/neutrals";
import type { Autosave } from "@/lib/use-autosave";
import { useAdminSettings } from "./admin-form";

/** tokens.css's highlight, shown as the placeholder and used by the preview when the field is blank. */
const DEFAULT_HIGHLIGHT = "#ff6a45";

const NEUTRAL_OPTIONS = { default: "Slate (default)", gray: "Gray", zinc: "Zinc", neutral: "Neutral", stone: "Stone" };
const RADIUS_OPTIONS = { default: "Default", "0rem": "Square", "0.375rem": "Small", "0.625rem": "Medium", "1rem": "Large" };
const THEME_OPTIONS = { system: "Follow the device", light: "Light", dark: "Dark" };

type ColorKey = "Primary" | "Highlight" | "Background" | "Surface" | "Sidebar";
type Colors = Record<`${Scheme}${ColorKey}`, string>;

/** The theme as the form describes it right now; neutralTokens ignores half-typed colors. */
function formTheme(neutral: string, colors: Colors): InstanceTheme {
  const palette = (scheme: Scheme) => ({
    background: colors[`${scheme}Background`],
    surface: colors[`${scheme}Surface`],
    sidebar: colors[`${scheme}Sidebar`],
  });
  return { ...(neutral !== "default" && { neutral: neutral as NeutralBase }), light: palette("light"), dark: palette("dark") };
}

function Status({ label, ratio, needed, scheme, tokens }: { label: string; ratio: number; needed: number; scheme: Scheme; tokens: Neutrals }) {
  const ok = ratio >= needed;
  return (
    <span className={cn(!ok && "font-medium")} style={{ color: ok ? tokens.mutedForeground : ACCENT_TEXT[scheme].destructive }}>
      {label} {ratio.toFixed(1)}:1 {ok ? "✓" : `(needs ${needed}:1)`}
    </span>
  );
}

function Preview({ scheme, tokens, primary, highlight, radius }: { scheme: Scheme; tokens: Neutrals; primary: string; highlight: string; radius: string }) {
  const p = HEX_COLOR.test(primary) ? primary : tokens.primary;
  const h = HEX_COLOR.test(highlight) ? highlight : DEFAULT_HIGHLIGHT;
  const link = textShade(HEX_COLOR.test(highlight) ? highlight : ACCENT_TEXT[scheme].highlightText, tokens.background, tokens.card);
  const buttonRatio = Math.min(contrastRatio(p, tokens.background), contrastRatio(p, tokens.card));
  const surfaces = [tokens.background, tokens.card, tokens.muted, tokens.sidebar];
  const textRatio = Math.min(...surfaces.map((s) => contrastRatio(tokens.mutedForeground, s)));
  const rounded = { borderRadius: radius || "0.625rem" };
  return (
    <div
      className="flex overflow-hidden rounded-md border"
      style={{ backgroundColor: tokens.background, borderColor: tokens.border, color: tokens.foreground }}
      aria-label={`${scheme === "dark" ? "Dark" : "Light"} preview`}
    >
      <div className="flex w-24 shrink-0 flex-col gap-1 border-r p-2 text-xs" style={{ backgroundColor: tokens.sidebar, borderColor: tokens.sidebarBorder }}>
        <span className="rounded-md px-2 py-1.5 font-medium" style={{ backgroundColor: tokens.sidebarAccent }}>
          Home
        </span>
        <span className="px-2 py-1.5" style={{ color: tokens.mutedForeground }}>
          Bookings
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <span className="text-xs font-medium tracking-wide uppercase" style={{ color: tokens.mutedForeground }}>
          {scheme}
        </span>
        <div className="flex flex-col items-start gap-3 border p-3" style={{ ...rounded, backgroundColor: tokens.card, borderColor: tokens.border }}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="px-3.5 py-2 text-sm font-medium" style={{ ...rounded, backgroundColor: p, color: readableForeground(p) }}>
              Book a time
            </span>
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ backgroundColor: h, color: readableForeground(h) }}>
              3
            </span>
            <span className="text-sm underline" style={{ color: link }}>
              A link
            </span>
          </div>
          <span className="rounded-md px-2 py-1 text-xs" style={{ backgroundColor: tokens.muted, color: tokens.mutedForeground }}>
            Muted text
          </span>
        </div>
        <span className="flex flex-col gap-0.5 text-xs">
          <Status label="Button contrast" ratio={buttonRatio} needed={UI_CONTRAST} scheme={scheme} tokens={tokens} />
          <Status label="Muted text" ratio={textRatio} needed={TEXT_CONTRAST} scheme={scheme} tokens={tokens} />
        </span>
      </div>
    </div>
  );
}

type ThemeValues = Colors & { neutral: string; radius: string; defaultTheme: string };
export type ThemeSettingsForm = Autosave<ThemeValues>;

/** The Theme tab's values: the neutral base, the colors, the radius and the default mode. */
export function useThemeSettings(settings: Pick<ResolvedSettings, "theme" | "radius" | "defaultTheme">) {
  const { theme } = settings;
  return useAdminSettings<ThemeValues>(
    {
      neutral: neutralBase(theme) === "slate" ? "default" : neutralBase(theme),
      lightPrimary: theme.light?.primary ?? "",
      lightHighlight: theme.light?.highlight ?? "",
      lightBackground: theme.light?.background ?? "",
      lightSurface: theme.light?.surface ?? "",
      lightSidebar: theme.light?.sidebar ?? "",
      darkPrimary: theme.dark?.primary ?? "",
      darkHighlight: theme.dark?.highlight ?? "",
      darkBackground: theme.dark?.background ?? "",
      darkSurface: theme.dark?.surface ?? "",
      darkSidebar: theme.dark?.sidebar ?? "",
      radius: settings.radius ?? "default",
      defaultTheme: settings.defaultTheme,
    },
    saveThemeAction,
  );
}

/** Colors, surfaces and corners, with a light and a dark preview. */
export function ThemeTab({ form }: { form: ThemeSettingsForm }) {
  const colors = form.values;
  const current = formTheme(form.values.neutral, colors);
  const tokens = { light: neutralTokens(current, "light"), dark: neutralTokens(current, "dark") };
  const radius = form.values.radius === "default" ? "" : form.values.radius;

  // A blank field's placeholder is what applies: the base's color, a surface that follows the
  // background, or a sidebar that follows the surface. Light mode on the left, dark on the right.
  const field = (scheme: Scheme, key: ColorKey, placeholder: string) => (
    <ColorSetting form={form} name={`${scheme}${key}`} label={`${key} (${scheme})`} placeholder={placeholder} />
  );

  return (
    <>
      <ConfigSection id="neutral-heading" title="Neutral base" description="The gray family for text, borders and muted areas (shadcn/ui's base colors).">
        <SelectSetting form={form} name="neutral" label="Neutral base" options={NEUTRAL_OPTIONS} />
      </ConfigSection>

      <ConfigSection
        id="surfaces-heading"
        title="Surfaces"
        description="Background colors the page; surface colors cards, menus and dialogs; sidebar colors the dashboard's side panel and its phone menu (blank: the surface color). Borders, muted areas and secondary text follow from them, tinted by the neutral base."
      >
        <div className="grid gap-4 medium:grid-cols-2">
          {field("light", "Background", tokens.light.background)}
          {field("dark", "Background", tokens.dark.background)}
          {field("light", "Surface", tokens.light.card)}
          {field("dark", "Surface", tokens.dark.card)}
          {field("light", "Sidebar", tokens.light.sidebar)}
          {field("dark", "Sidebar", tokens.dark.sidebar)}
        </div>
      </ConfigSection>

      <ConfigSection id="colors-heading" title="Colors" description="Primary colors buttons and focus rings; highlight colors badges, links and progress. Team and embed brand colors still win on their booking pages.">
        <div className="grid gap-4 medium:grid-cols-2">
          {field("light", "Primary", tokens.light.primary)}
          {field("dark", "Primary", tokens.dark.primary)}
          {field("light", "Highlight", DEFAULT_HIGHLIGHT)}
          {field("dark", "Highlight", DEFAULT_HIGHLIGHT)}
        </div>
        <div className="grid gap-3 medium:grid-cols-2">
          <Preview scheme="light" tokens={tokens.light} primary={colors.lightPrimary} highlight={colors.lightHighlight} radius={radius} />
          <Preview scheme="dark" tokens={tokens.dark} primary={colors.darkPrimary} highlight={colors.darkHighlight} radius={radius} />
        </div>
      </ConfigSection>

      <ConfigSection id="radius-heading" title="Corner radius" description="How round buttons, fields and cards are.">
        <SelectSetting form={form} name="radius" label="Corner radius" options={RADIUS_OPTIONS} />
      </ConfigSection>

      <ConfigSection id="mode-heading" title="Default color mode" description="For visitors who haven't picked one. Signed-in users' own choice wins.">
        <SelectSetting form={form} name="defaultTheme" label="Default color mode" options={THEME_OPTIONS} />
      </ConfigSection>
    </>
  );
}
