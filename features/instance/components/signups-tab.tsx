"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ComboboxSetting, ConfigForm, SelectSetting, SwitchList, SwitchSetting } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { timeZoneOptions } from "@/components/ui/combobox";
import type { SignupMode } from "@/lib/auth/policy";
import { weekdayName } from "@/features/settings/display";
import { LOCALE_LABELS, type Locale, SUPPORTED_LOCALES } from "@/lib/i18n/config";
import type { ResolvedSettings } from "../defaults";
import { saveSignupsAction } from "../server/actions";
import { useAdminSettings } from "./admin-form";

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
  const s = useTranslations("admin.signups");
  const locale = useLocale();
  const modeLabels: Record<SignupMode, string> = { open: s("modes.open"), invite_only: s("modes.inviteOnly"), disabled: s("modes.disabled") };
  const modeInline: Record<SignupMode, string> = { open: s("modesInline.open"), invite_only: s("modesInline.inviteOnly"), disabled: s("modesInline.disabled") };
  const withDefault = (value: string) => s("withDefault", { value });
  return (
    <>
      <ConfigForm form={form}>
        <ConfigSection
          id="signup-heading"
          title={s("title")}
          description={s("description", { count: signupsThisMonth, mode: modeInline[envSignupMode] })}
        >
          <SelectSetting
            form={form}
            name="signupMode"
            label={s("label")}
            options={{ env: s("serverDefaultMode", { mode: modeLabels[envSignupMode] }), ...modeLabels }}
            hint={s("hint")}
          />
        </ConfigSection>
        {providers.length > 0 && (
          <ConfigSection id="oauth-heading" title={s("oauthTitle")} description={s("oauthDescription")}>
            <SwitchList>
              {providers.includes("google") && <SwitchSetting form={form} name="oauthGoogleHidden" title={s("hideGoogle")} />}
              {providers.includes("microsoft") && <SwitchSetting form={form} name="oauthMicrosoftHidden" title={s("hideMicrosoft")} />}
            </SwitchList>
          </ConfigSection>
        )}
        <ConfigSection id="defaults-heading" title={s("defaultsTitle")} description={s("defaultsDescription")}>
          <div className="grid gap-3 medium:grid-cols-2">
            <ComboboxSetting
              form={form}
              name="defaultTimeZone"
              label={s("timeZone")}
              options={[{ value: "default", label: withDefault("UTC") }, ...timeZoneOptions(timeZones, settings.defaultTimeZone)]}
              searchPlaceholder={s("timeZoneSearch")}
              emptyText={s("timeZoneEmpty")}
            />
            <SelectSetting form={form} name="defaultWeekStart" label={s("weekStart")} options={[["default", withDefault(weekdayName(1, locale))], ["0", weekdayName(0, locale)], ["1", weekdayName(1, locale)], ["6", weekdayName(6, locale)]]} />
            <SelectSetting form={form} name="defaultTimeFormat" label={s("timeFormat")} options={[["default", withDefault(s("hour24"))], ["12", s("hour12")], ["24", s("hour24")]]} />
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
        {s.rich("brandingNote", {
          link: (chunks) => <Link href="/admin/branding?tab=pages" className="underline hover:text-foreground">{chunks}</Link>,
        })}
      </p>
    </>
  );
}
