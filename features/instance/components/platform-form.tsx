"use client";

import { ComboboxSetting, SelectSetting, SwitchList, SwitchSetting, TextSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { timeZoneOptions } from "@/components/ui/combobox";
import type { SignupMode } from "@/lib/auth/policy";
import { DEFAULT_SETTINGS, type ResolvedSettings } from "../defaults";
import { savePlatformAction } from "../server/actions";
import { AdminConfigPage, useAdminSettings } from "./admin-form";

const MODE_LABELS: Record<SignupMode, string> = { open: "Open to everyone", invite_only: "Invite only", disabled: "Closed" };

type Props = {
  settings: ResolvedSettings;
  envSignupMode: SignupMode;
  providers: ("google" | "microsoft")[];
  timeZones: string[];
};

/** A blank text field means the default, shown as its placeholder. */
const unlessDefault = (value: string, fallback: string) => (value === fallback ? "" : value);

export function PlatformForm({ settings, envSignupMode, providers, timeZones }: Props) {
  const form = useAdminSettings(
    {
      signupMode: settings.signupMode ?? "env",
      oauthGoogleHidden: settings.oauthGoogleHidden,
      oauthMicrosoftHidden: settings.oauthMicrosoftHidden,
      landingHeadline: unlessDefault(settings.landingHeadline, DEFAULT_SETTINGS.landingHeadline),
      landingBody: unlessDefault(settings.landingBody, DEFAULT_SETTINGS.landingBody),
      loginMessage: settings.loginMessage ?? "",
      defaultTimeZone: settings.defaultTimeZone ?? "default",
      defaultWeekStart: String(settings.defaultWeekStart ?? "default"),
      defaultTimeFormat: String(settings.defaultTimeFormat ?? "default"),
    },
    savePlatformAction,
  );
  return (
    <AdminConfigPage title="Platform" form={form}>
      <ConfigSection id="signup-heading" title="Sign-ups" description="Who can create an account. The first account always becomes the administrator, whatever the mode.">
        <SelectSetting
          form={form}
          name="signupMode"
          label="Who can create an account"
          options={{ env: `Server default (${MODE_LABELS[envSignupMode]})`, ...MODE_LABELS }}
          hint="Invite only: people a team invited can join with a sign-in link or OAuth."
        />
      </ConfigSection>
      {providers.length > 0 && (
        <ConfigSection id="oauth-heading" title="Sign-in buttons" description="Only hides a button; remove the provider's credentials from the server to turn it off.">
          <SwitchList>
            {providers.includes("google") && <SwitchSetting form={form} name="oauthGoogleHidden" title="Hide “Continue with Google”" />}
            {providers.includes("microsoft") && <SwitchSetting form={form} name="oauthMicrosoftHidden" title="Hide “Continue with Microsoft”" />}
          </SwitchList>
        </ConfigSection>
      )}
      <ConfigSection id="home-heading" title="Home page" description="Plain text; leave a field blank for the default.">
        <TextSetting form={form} name="landingHeadline" label="Home page headline" placeholder={DEFAULT_SETTINGS.landingHeadline} maxLength={120} />
        <TextSetting form={form} name="landingBody" label="Home page text" placeholder={DEFAULT_SETTINGS.landingBody} maxLength={600} multiline />
      </ConfigSection>
      <ConfigSection id="notice-heading" title="Sign-in notice" description="Shown above the sign-in and sign-up forms, e.g. who to contact for access.">
        <TextSetting form={form} name="loginMessage" label="Sign-in notice" maxLength={300} multiline />
      </ConfigSection>
      <ConfigSection id="defaults-heading" title="New account defaults" description="Applied when an account is created; people can change them in their settings.">
        <ComboboxSetting
          form={form}
          name="defaultTimeZone"
          label="Time zone"
          options={[{ value: "default", label: "UTC (default)" }, ...timeZoneOptions(timeZones, settings.defaultTimeZone)]}
          searchPlaceholder="Search time zones…"
          emptyText="No time zone found."
        />
        <SelectSetting form={form} name="defaultWeekStart" label="Week starts on" options={[["default", "Monday (default)"], ["0", "Sunday"], ["1", "Monday"], ["6", "Saturday"]]} />
        <SelectSetting form={form} name="defaultTimeFormat" label="Time format" options={[["default", "24-hour (default)"], ["12", "12-hour"], ["24", "24-hour"]]} />
      </ConfigSection>
    </AdminConfigPage>
  );
}
