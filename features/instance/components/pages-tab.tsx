"use client";

import { useTranslations } from "next-intl";
import { TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import type { Autosave } from "@/lib/use-autosave";
import { DEFAULT_SETTINGS, type ResolvedSettings } from "../defaults";
import { saveHomePageAction } from "../server/actions";
import { useAdminSettings } from "./admin-form";

/** A blank text field means the default, shown as its placeholder. */
const unlessDefault = (value: string, fallback: string) => (value === fallback ? "" : value);

/** The Pages tab's values: the home page text and the sign-in notice (once on Platform). */
export function usePagesSettings(settings: Pick<ResolvedSettings, "landingHeadline" | "landingBody" | "loginMessage">) {
  return useAdminSettings(
    {
      landingHeadline: unlessDefault(settings.landingHeadline, DEFAULT_SETTINGS.landingHeadline),
      landingBody: unlessDefault(settings.landingBody, DEFAULT_SETTINGS.landingBody),
      loginMessage: settings.loginMessage ?? "",
    },
    saveHomePageAction,
  );
}

export type PagesForm = Autosave<ReturnType<typeof usePagesSettings>["values"]>;

/** The words on the public pages: the home page and the sign-in notice. Plain text. */
export function PagesTab({ form }: { form: PagesForm }) {
  const t = useTranslations("admin.pages");
  // The built-in text follows the page's language; the stored default is still the English one.
  const defaults = useTranslations("booking.landing");
  return (
    <>
      <ConfigSection id="home-heading" title={t("homeTitle")} description={t("homeDescription")}>
        <TextSetting form={form} name="landingHeadline" label={t("headline")} placeholder={defaults("headline")} maxLength={120} />
        <TextSetting form={form} name="landingBody" label={t("text")} placeholder={defaults("body")} maxLength={600} multiline />
      </ConfigSection>
      <ConfigSection id="notice-heading" title={t("noticeTitle")} description={t("noticeDescription")}>
        <TextSetting form={form} name="loginMessage" label={t("noticeLabel")} maxLength={300} multiline />
      </ConfigSection>
    </>
  );
}
