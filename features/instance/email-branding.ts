import { assetUrl, DEFAULT_SETTINGS, type ResolvedSettings } from "./defaults";
import type { Locale } from "@/lib/i18n/config";
import { translator } from "@/lib/i18n/translator";
import { readableForeground } from "./theme/contrast";

/** What transactional emails need from the instance branding (ADM-011). */
export type EmailBranding = {
  appName: string;
  /** Absolute URL of a raster logo; null for none or SVG (most email clients don't render SVG). */
  logoUrl: string | null;
  buttonColor: string;
  buttonTextColor: string;
  /** The admin's own footer text, or null for the translated default footers. */
  customFooter: string | null;
};

type BrandingSource = Pick<ResolvedSettings, "appName" | "emailFooterText" | "emailButtonColor" | "assets">;

/** The footer an email carries: the admin's own text, else the translated default (the Emails tab shows it as a placeholder). */
export function emailFooter(settings: Pick<ResolvedSettings, "appName" | "emailFooterText">, kind: "account" | "booking", locale: Locale = "en"): string {
  return settings.emailFooterText || translator(locale, "email")(kind === "booking" ? "footer.booking" : "footer.account", { appName: settings.appName });
}

export function emailBranding(settings: BrandingSource, appUrl: string): EmailBranding {
  const logo = settings.assets.logo;
  const raster = logo && logo.mimeType !== "image/svg+xml";
  return {
    appName: settings.appName,
    logoUrl: raster ? new URL(assetUrl(settings, "logo"), appUrl).toString() : null,
    buttonColor: settings.emailButtonColor,
    buttonTextColor: readableForeground(settings.emailButtonColor),
    customFooter: settings.emailFooterText || null,
  };
}

export const DEFAULT_EMAIL_BRANDING: EmailBranding = emailBranding(DEFAULT_SETTINGS, "http://localhost");
