"use client";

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
  return (
    <>
      <ConfigSection id="home-heading" title="Home page" description="What a visitor sees at the site's address before signing in. Leave a field blank for the default.">
        <TextSetting form={form} name="landingHeadline" label="Home page headline" placeholder={DEFAULT_SETTINGS.landingHeadline} maxLength={120} />
        <TextSetting form={form} name="landingBody" label="Home page text" placeholder={DEFAULT_SETTINGS.landingBody} maxLength={600} multiline />
      </ConfigSection>
      <ConfigSection id="notice-heading" title="Sign-in notice" description="Shown above the sign-in and sign-up forms, for example who to ask for an account.">
        <TextSetting form={form} name="loginMessage" label="Sign-in notice" maxLength={300} multiline />
      </ConfigSection>
    </>
  );
}
