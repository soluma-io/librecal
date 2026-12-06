"use client";

import { useLocale, useTranslations } from "next-intl";
import { ColorSetting, TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import type { Locale } from "@/lib/i18n/config";
import type { ResolvedSettings } from "../defaults";
import { emailFooter } from "../email-branding";
import { saveEmailAction } from "../server/actions";
import { HEX_COLOR, readableForeground } from "../theme/contrast";
import type { Autosave } from "@/lib/use-autosave";
import { useAdminSettings } from "./admin-form";

const DEFAULT_BUTTON = "#111827";

type Props = { settings: Pick<ResolvedSettings, "appName" | "emailFooterText" | "emailButtonColor"> };

/** The Emails tab's values: the button color and the footer line. */
export function useEmailSettings(settings: Props["settings"]) {
  return useAdminSettings(
    {
      emailButtonColor: settings.emailButtonColor === DEFAULT_BUTTON ? "" : settings.emailButtonColor,
      emailFooterText: settings.emailFooterText ?? "",
    },
    saveEmailAction,
  );
}

export type EmailSettingsForm = Autosave<{ emailButtonColor: string; emailFooterText: string }>;

/** The button color and footer of every email, with a preview. */
export function EmailTab({ form, settings }: Props & { form: EmailSettingsForm }) {
  const t = useTranslations("admin.emails");
  const locale = useLocale() as Locale;
  const color = form.values.emailButtonColor;
  const button = HEX_COLOR.test(color) ? color : DEFAULT_BUTTON;
  return (
    <>
      <ConfigSection id="email-button-heading" title={t("buttonTitle")} description={t("buttonDescription")}>
        <ColorSetting form={form} name="emailButtonColor" label={t("buttonLabel")} placeholder={DEFAULT_BUTTON} />
      </ConfigSection>
      <ConfigSection id="email-footer-heading" title={t("footerTitle")} description={t("footerDescription")}>
        <TextSetting
          form={form}
          name="emailFooterText"
          label={t("footerLabel")}
          maxLength={300}
          placeholder={emailFooter({ ...settings, emailFooterText: null }, "account", locale)}
          multiline
        />
      </ConfigSection>
      <ConfigSection id="email-preview-heading" title={t("previewTitle")} description={t("previewDescription")}>
        <div className="flex flex-col items-start gap-3 rounded-md border border-border bg-[#f6f7f9] p-4 text-[#334155]" aria-labelledby="email-preview-heading" role="img">
          <span className="text-sm">{t("previewText")}</span>
          <span className="rounded-md px-4 py-2 text-sm" style={{ backgroundColor: button, color: readableForeground(button) }}>
            {t("previewButton")}
          </span>
        </div>
      </ConfigSection>
    </>
  );
}
