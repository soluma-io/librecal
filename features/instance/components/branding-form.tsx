"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { SwitchList, SwitchSetting, TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { ResolvedSettings } from "../defaults";
import { saveBrandingAction } from "../server/actions";
import { AdminConfigPage, useAdminSettings } from "./admin-form";

type Props = {
  settings: Pick<ResolvedSettings, "appName" | "description" | "hidePoweredBy" | "hideSourceLink">;
  sourceUrl: string;
  /** The logo and icon uploads: their own forms, under the saved fields. */
  images: ReactNode;
};

export function BrandingForm({ settings, sourceUrl, images }: Props) {
  const form = useAdminSettings(
    {
      appName: settings.appName,
      description: settings.description,
      hidePoweredBy: settings.hidePoweredBy,
      hideSourceLink: settings.hideSourceLink,
    },
    saveBrandingAction,
  );
  return (
    <AdminConfigPage title="Branding" form={form} after={images}>
      <ConfigSection id="app-name-heading" title="App name" description="Used in page titles, headers and emails.">
        <TextSetting form={form} name="appName" label="App name" maxLength={60} required />
      </ConfigSection>
      <ConfigSection id="description-heading" title="Description" description="Shown to search engines and link previews. Leave blank for the default.">
        <TextSetting form={form} name="description" label="Description" maxLength={200} multiline />
      </ConfigSection>
      <ConfigSection id="footer-heading" title="Footer" description="The line at the bottom of booking, sign-in and dashboard pages.">
        <SwitchList>
          <SwitchSetting form={form} name="hidePoweredBy" title="Hide “Powered by LibreCal”" description="Removes the attribution text from the footer." />
          <SwitchSetting
            form={form}
            name="hideSourceLink"
            title="Hide the source code link"
            description="The footer links to an About page instead, which always offers the source code."
          />
        </SwitchList>
        {form.values.hideSourceLink && (
          <Alert>
            <AlertDescription>
              If this server runs a modified version of LibreCal, the AGPL-3.0 (section 13) requires you to offer
              its source code to everyone who uses it. The link stays on <Link href="/about" className="underline">/about</Link>;
              make sure SOURCE_URL points to your fork (currently {sourceUrl}).
            </AlertDescription>
          </Alert>
        )}
      </ConfigSection>
    </AdminConfigPage>
  );
}
