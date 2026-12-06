"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ComboboxSetting, ConfigForm, SelectSetting, SwitchList, SwitchSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { timeZoneOptions } from "@/components/ui/combobox";
import type { SignupMode } from "@/lib/auth/policy";
import { LOCALE_LABELS, type Locale, SUPPORTED_LOCALES } from "@/lib/i18n/config";
import type { ResolvedSettings } from "../defaults";
import { saveSignupsAction } from "../server/actions";
import { useAdminSettings } from "./admin-form";

const MODE_LABELS: Record<SignupMode, string> = { open: "Open to everyone", invite_only: "Invite only", disabled: "Closed" };

export type SignupsTabProps = {
  settings: ResolvedSettings;
  envSignupMode: SignupMode;
  providers: ("google" | "microsoft")[];
  timeZones: string[];
  /** The language an unset choice falls back to (DEFAULT_LOCALE, else English), computed on the server. */
  serverDefaultLocale: Locale;
  /** Accounts made since the first of this month (the Overview's Sign-ups tile, once). */
  signupsThisMonth: number;
};

export function useSignupsSettings(settings: ResolvedSettings) {
  return useAdminSettings(
    {
      signupMode: settings.signupMode ?? "env",
      oauthGoogleHidden: settings.oauthGoogleHidden,
      oauthMicrosoftHidden: settings.oauthMicrosoftHidden,
      defaultTimeZone: settings.defaultTimeZone ?? "default",
      defaultWeekStart: String(settings.defaultWeekStart ?? "default"),
      defaultTimeFormat: String(settings.defaultTimeFormat ?? "default"),
      defaultLocale: settings.defaultLocale ?? "default",
    },
    saveSignupsAction,
  );
}

/**
 * Users' Sign-ups tab: who may make an account, how they sign in, and what a new account starts
 * with. Saved on change; the home page text and sign-in notice (once beside these, on Platform)
 * are on Branding's Pages tab.
 */
export function SignupsTab({ form, settings, envSignupMode, providers, timeZones, serverDefaultLocale, signupsThisMonth }: SignupsTabProps & {
  form: ReturnType<typeof useSignupsSettings>;
}) {
  const t = useTranslations("admin.platform");
  return (
    <>
      <ConfigForm form={form}>
        <ConfigSection
          id="signup-heading"
          title="Who can create an account"
          description={`Sign-ups this month: ${signupsThisMonth}. The server's default is ${MODE_LABELS[envSignupMode].toLowerCase()}; the first account always becomes the administrator.`}
        >
          <SelectSetting
            form={form}
            name="signupMode"
            label="Who can create an account"
            options={{ env: `Server default (${MODE_LABELS[envSignupMode]})`, ...MODE_LABELS }}
            hint="Invite only: people a team invited can join with a sign-in link or OAuth."
          />
        </ConfigSection>
        {providers.length > 0 && (
          <ConfigSection id="oauth-heading" title="Sign-in options" description="Which buttons the sign-in page shows. Hiding one does not turn it off: remove the provider's credentials from the server for that.">
            <SwitchList>
              {providers.includes("google") && <SwitchSetting form={form} name="oauthGoogleHidden" title="Hide “Continue with Google”" />}
              {providers.includes("microsoft") && <SwitchSetting form={form} name="oauthMicrosoftHidden" title="Hide “Continue with Microsoft”" />}
            </SwitchList>
          </ConfigSection>
        )}
        <ConfigSection id="defaults-heading" title="New account defaults" description="What a new account starts with. People can change their own later.">
          <div className="grid gap-3 medium:grid-cols-2">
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
            <SelectSetting
              form={form}
              name="defaultLocale"
              label={t("defaultLanguage")}
              hint={t("defaultLanguageHint")}
              options={[["default", t("serverDefault", { language: LOCALE_LABELS[serverDefaultLocale] })], ...SUPPORTED_LOCALES.map((l): [string, string] => [l, LOCALE_LABELS[l]])]}
            />
          </div>
        </ConfigSection>
      </ConfigForm>
      <p className="text-sm text-muted-foreground">
        The home page text and the sign-in notice are on <Link href="/admin/branding?tab=pages" className="underline hover:text-foreground">Branding, Pages</Link>.
      </p>
    </>
  );
}
