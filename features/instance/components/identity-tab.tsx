"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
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
  const t = useTranslations("admin.identity");
  return (
    <>
      <ConfigSection id="name-heading" title={t("nameTitle")} description={t("nameDescription")}>
        <TextSetting form={form} name="appName" label={t("appName")} maxLength={60} required />
        <TextSetting
          form={form}
          name="description"
          label={t("description")}
          hint={t("descriptionHint")}
          maxLength={200}
        />
      </ConfigSection>
      {images}
      <ConfigSection id="credits-heading" title={t("creditsTitle")} description={t("creditsDescription")}>
        <SwitchList>
          <SwitchSetting form={form} name="hidePoweredBy" title={t("hidePoweredByTitle")} description={t("hidePoweredByDescription")} />
          <SwitchSetting
            form={form}
            name="hideSourceLink"
            title={t("hideSourceTitle")}
            description={t("hideSourceDescription")}
          />
        </SwitchList>
        {form.values.hideSourceLink && (
          <Alert>
            <AlertDescription>
              {t.rich("licenseNotice", {
                sourceUrl,
                about: (chunks) => <Link href="/about" className="underline">{chunks}</Link>,
              })}
            </AlertDescription>
          </Alert>
        )}
      </ConfigSection>
    </>
  );
}
