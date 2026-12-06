"use client";

import { FileText, Mail, Palette, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { ConfigForm } from "@/components/config-fields";
import { ConfigPage } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";
import type { ResolvedSettings } from "../defaults";
import { EmailTab, useEmailSettings } from "./emails-tab";
import { IdentityTab, useIdentitySettings } from "./identity-tab";
import { PagesTab, usePagesSettings } from "./pages-tab";
import { ThemeTab, useThemeSettings } from "./theme-tab";

type BrandingTab = "identity" | "theme" | "emails" | "pages";

/**
 * Administration / Branding (rules 13 and 15): what people see of this instance, in four tabs.
 * Identity: name, description, logos and icons, credits. Theme: colors, corners, color mode.
 * Emails: the button color, the footer, a preview. Pages: the home page and the sign-in notice.
 * Each tab saves on change; the page holds every tab's values, so switching tabs keeps them.
 */
export function BrandingPage({ settings, sourceUrl, images }: {
  settings: ResolvedSettings;
  sourceUrl: string;
  /** The logo and icon uploads (Identity); they save as soon as a file is picked. */
  images: ReactNode;
}) {
  const identity = useIdentitySettings(settings);
  const theme = useThemeSettings(settings);
  const emails = useEmailSettings(settings);
  const pages = usePagesSettings(settings);
  const failed = (errors: object) => Object.keys(errors).length > 0;
  const tabs: ConfigTab<BrandingTab>[] = [
    { id: "identity", label: "Identity", icon: Sparkles, invalid: failed(identity.errors) },
    { id: "theme", label: "Theme", icon: Palette, invalid: failed(theme.errors) },
    { id: "emails", label: "Emails", icon: Mail, invalid: failed(emails.errors) },
    { id: "pages", label: "Pages", icon: FileText, invalid: failed(pages.errors) },
  ];
  const tab = useConfigTab(tabs);
  return (
    <ConfigPage
      crumbs={[{ label: "Administration" }, { label: "Branding" }]}
      title="Branding"
      tabs={<ConfigTabs label="Branding" tabs={tabs} current={tab} />}
    >
      {tab === "identity" && (
        <ConfigForm form={identity}>
          <IdentityTab form={identity} sourceUrl={sourceUrl} images={images} />
        </ConfigForm>
      )}
      {tab === "theme" && (
        <ConfigForm form={theme}>
          <ThemeTab form={theme} />
        </ConfigForm>
      )}
      {tab === "emails" && (
        <ConfigForm form={emails}>
          <EmailTab form={emails} settings={settings} />
        </ConfigForm>
      )}
      {tab === "pages" && (
        <ConfigForm form={pages}>
          <PagesTab form={pages} />
        </ConfigForm>
      )}
    </ConfigPage>
  );
}
