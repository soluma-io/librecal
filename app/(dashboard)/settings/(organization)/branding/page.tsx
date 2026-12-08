import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { AssetUploads } from "@/features/instance/components/asset-uploads";
import { BrandingPage } from "@/features/instance/components/branding-page";
import { assetUrl } from "@/features/instance/defaults";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.meta"))("branding") };
}

/** Branding, Theme and Emails were three pages; now they are Branding's tabs (the old addresses redirect, next.config.ts). */
export default async function BrandingAdminPage() {
  // The layout checks too, but a layout does not re-run on client navigation.
  await requireAdmin();
  // Uncached: the admin sees exactly what is saved.
  const [settings, t] = await Promise.all([loadInstanceSettings(getDb()), getTranslations("admin.assets")]);
  const url = (kind: Parameters<typeof assetUrl>[1]) => (settings.assets[kind] ? assetUrl(settings, kind) : null);
  return (
    <BrandingPage
      settings={settings}
      sourceUrl={getEnv().SOURCE_URL}
      images={
        <AssetUploads
          slots={[
            { kind: "logo", label: t("logo.label"), hint: t("logo.hint"), alt: t("logo.alt"), reset: t("logo.reset"), url: url("logo") },
            { kind: "logo_dark", label: t("logoDark.label"), hint: t("logoDark.hint"), alt: t("logoDark.alt"), reset: t("logoDark.reset"), url: url("logo_dark"), dark: true },
            { kind: "favicon", label: t("favicon.label"), hint: t("favicon.hint"), alt: t("favicon.alt"), reset: t("favicon.reset"), url: url("favicon") },
            { kind: "apple_icon", label: t("appleIcon.label"), hint: t("appleIcon.hint"), alt: t("appleIcon.alt"), reset: t("appleIcon.reset"), url: url("apple_icon") },
          ]}
        />
      }
    />
  );
}
