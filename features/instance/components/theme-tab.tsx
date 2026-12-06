"use client";

import { useFormatter, useTranslations } from "next-intl";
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
  const t = useTranslations("admin.theme");
  const format = useFormatter();
  const ok = ratio >= needed;
  const shown = format.number(Number(ratio.toFixed(1)), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <span className={cn(!ok && "font-medium")} style={{ color: ok ? tokens.mutedForeground : ACCENT_TEXT[scheme].destructive }}>
      {ok ? t("contrastOk", { label, ratio: shown }) : t("contrastLow", { label, ratio: shown, needed: format.number(needed) })}
    </span>
  );
}

function Preview({ scheme, tokens, primary, highlight, radius }: { scheme: Scheme; tokens: Neutrals; primary: string; highlight: string; radius: string }) {
  const t = useTranslations("admin.theme");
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
      aria-label={scheme === "dark" ? t("previewDark") : t("previewLight")}
    >
      <div className="flex w-24 shrink-0 flex-col gap-1 border-r p-2 text-xs" style={{ backgroundColor: tokens.sidebar, borderColor: tokens.sidebarBorder }}>
        <span className="rounded-md px-2 py-1.5 font-medium" style={{ backgroundColor: tokens.sidebarAccent }}>
          {t("previewHome")}
        </span>
        <span className="px-2 py-1.5" style={{ color: tokens.mutedForeground }}>
          {t("previewBookings")}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <span className="text-xs font-medium tracking-wide uppercase" style={{ color: tokens.mutedForeground }}>
          {scheme === "dark" ? t("schemes.dark") : t("schemes.light")}
        </span>
        <div className="flex flex-col items-start gap-3 border p-3" style={{ ...rounded, backgroundColor: tokens.card, borderColor: tokens.border }}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="px-3.5 py-2 text-sm font-medium" style={{ ...rounded, backgroundColor: p, color: readableForeground(p) }}>
              {t("previewBook")}
            </span>
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ backgroundColor: h, color: readableForeground(h) }}>
              {3}
            </span>
            <span className="text-sm underline" style={{ color: link }}>
              {t("previewLink")}
            </span>
          </div>
          <span className="rounded-md px-2 py-1 text-xs" style={{ backgroundColor: tokens.muted, color: tokens.mutedForeground }}>
            {t("previewMuted")}
          </span>
        </div>
        <span className="flex flex-col gap-0.5 text-xs">
          <Status label={t("buttonContrast")} ratio={buttonRatio} needed={UI_CONTRAST} scheme={scheme} tokens={tokens} />
          <Status label={t("mutedContrast")} ratio={textRatio} needed={TEXT_CONTRAST} scheme={scheme} tokens={tokens} />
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
  const t = useTranslations("admin.theme");
  const neutralOptions = { default: t("neutral.default"), gray: t("neutral.gray"), zinc: t("neutral.zinc"), neutral: t("neutral.neutral"), stone: t("neutral.stone") };
  const radiusOptions = { default: t("radius.default"), "0rem": t("radius.square"), "0.375rem": t("radius.small"), "0.625rem": t("radius.medium"), "1rem": t("radius.large") };
  const modeOptions = { system: t("mode.system"), light: t("mode.light"), dark: t("mode.dark") };
  const colorNames: Record<ColorKey, string> = {
    Primary: t("colors.primary"),
    Highlight: t("colors.highlight"),
    Background: t("colors.background"),
    Surface: t("colors.surface"),
    Sidebar: t("colors.sidebar"),
  };
  const colors = form.values;
  const current = formTheme(form.values.neutral, colors);
  const tokens = { light: neutralTokens(current, "light"), dark: neutralTokens(current, "dark") };
  const radius = form.values.radius === "default" ? "" : form.values.radius;

  // A blank field's placeholder is what applies: the base's color, a surface that follows the
  // background, or a sidebar that follows the surface. Light mode on the left, dark on the right.
  const field = (scheme: Scheme, key: ColorKey, placeholder: string) => (
    <ColorSetting form={form} name={`${scheme}${key}`} label={t("fieldLabel", { color: colorNames[key], scheme })} placeholder={placeholder} />
  );

  return (
    <>
      <ConfigSection id="neutral-heading" title={t("neutralTitle")} description={t("neutralDescription")}>
        <SelectSetting form={form} name="neutral" label={t("neutralLabel")} options={neutralOptions} />
      </ConfigSection>

      <ConfigSection
        id="surfaces-heading"
        title={t("surfacesTitle")}
        description={t("surfacesDescription")}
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

      <ConfigSection id="colors-heading" title={t("colorsTitle")} description={t("colorsDescription")}>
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

      <ConfigSection id="radius-heading" title={t("radiusTitle")} description={t("radiusDescription")}>
        <SelectSetting form={form} name="radius" label={t("radiusLabel")} options={radiusOptions} />
      </ConfigSection>

      <ConfigSection id="mode-heading" title={t("modeTitle")} description={t("modeDescription")}>
        <SelectSetting form={form} name="defaultTheme" label={t("modeLabel")} options={modeOptions} />
      </ConfigSection>
    </>
  );
}
