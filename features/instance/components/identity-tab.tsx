"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { SwitchList, SwitchSetting, TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { Autosave } from "@/lib/use-autosave";
import type { ResolvedSettings } from "../defaults";
import { saveBrandingAction } from "../server/actions";
import { useAdminSettings } from "./admin-form";

type Settings = Pick<ResolvedSettings, "appName" | "description" | "hidePoweredBy" | "hideSourceLink">;

/** The Identity tab's saved fields: the app's name and description and the credits. */
export function useIdentitySettings(settings: Settings) {
  return useAdminSettings(
    {
      appName: settings.appName,
      description: settings.description,
      hidePoweredBy: settings.hidePoweredBy,
      hideSourceLink: settings.hideSourceLink,
    },
    saveBrandingAction,
  );
}

export type IdentityForm = Autosave<ReturnType<typeof useIdentitySettings>["values"]>;

/** Who this instance is: its name and description, its logos and icons, and the footer's credits. */
export function IdentityTab({ form, sourceUrl, images }: { form: IdentityForm; sourceUrl: string; images: ReactNode }) {
  return (
    <>
      <ConfigSection id="name-heading" title="Name and description" description="Shown in the browser tab, on the home page and in emails.">
        <TextSetting form={form} name="appName" label="App name" maxLength={60} required />
        <TextSetting
          form={form}
          name="description"
          label="Description"
          hint="For search engines and link previews. Leave blank for the default."
          maxLength={200}
        />
      </ConfigSection>
      {images}
      <ConfigSection id="credits-heading" title="Credits" description="What the footer of booking, sign-in and dashboard pages says.">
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
    </>
  );
}
