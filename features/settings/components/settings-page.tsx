"use client";

import { AppWindow, CalendarDays, Globe, Moon, ShieldCheck, TriangleAlert, User } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { ComboboxSetting, ConfigField, ConfigForm, CONFIG_FIELD_CLASS, DangerZone, SelectSetting, SwitchList, SwitchSetting, TextSetting } from "@/components/config-fields";
import { ConfigPage, ConfigSection } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { timeZoneOptions } from "@/components/ui/combobox";
import { fromActionState, type SaveOutcome } from "@/lib/autosave";
import { isLocale, LOCALE_LABELS } from "@/lib/i18n/config";
import { useServerText } from "@/lib/i18n/server-text-client";
import { useAutosave } from "@/lib/use-autosave";
import { weekdayName } from "../display";
import { askedSettingsTab, SETTINGS_TABS, type SettingsTab, tabsWithErrors } from "../sections";
import type { Profile } from "../server/service";
import { saveSettingsAction } from "../server/actions";
import { ThemeTiles, ZoneClock } from "./preference-controls";

const ICONS = { profile: User, region: Globe, appearance: Moon, booking: CalendarDays, security: ShieldCheck, integrations: AppWindow, danger: TriangleAlert } as const;
const WEEK_START_DAYS = [0, 1, 6] as const;

type Values = {
  name: string; username: string; timeZone: string; locale: string; weekStart: string; timeFormat: string;
  theme: string; allowDynamicGroup: boolean;
};

/**
 * The Settings page (rule 13): Settings, seven tabs, one column; each setting saves as it
 * changes. Only the changed setting is sent, so a username that is refused (taken, reserved) stays
 * in its field with the reason under it and never holds back the others.
 */
export function SettingsPage({ profile, timeZones, host, security, integrations, children }: {
  profile: Profile;
  timeZones: string[];
  /** Public host shown before the username, e.g. "cal.example.com". */
  host: string;
  /** Two-factor sign-in (its own forms, saved by their own buttons), for the Security tab. */
  security: ReactNode;
  /** The apps that may act for the person and the webhooks that receive their bookings (read only), for the Integrations tab. */
  integrations: ReactNode;
  /** The account's deletion (its own confirm and form), for the Danger zone. */
  children: ReactNode;
}) {
  const t = useTranslations("settings.profile");
  const serverText = useServerText();
  const locale = useLocale();
  const router = useRouter();
  // The language shown in the picker: an account that still stores one the app no longer offers (tr) shows the one in use.
  const savedLocale = isLocale(profile.locale) ? profile.locale : locale;
  const form = useAutosave<Values>(
    {
      name: profile.name,
      username: profile.username ?? "",
      timeZone: profile.timeZone,
      locale: savedLocale,
      weekStart: String(profile.weekStart),
      timeFormat: String(profile.timeFormat),
      theme: profile.theme,
      allowDynamicGroup: profile.allowDynamicGroup,
    },
    async (values, field): Promise<SaveOutcome> => {
      const state = await saveSettingsAction({ [field]: values[field] });
      // The whole shell follows a new language, so it is asked again.
      if (state.status === "success" && field === "locale") router.refresh();
      const outcome = fromActionState(state);
      if (outcome.ok) return outcome;
      const fieldErrors = outcome.fieldErrors && Object.fromEntries(Object.entries(outcome.fieldErrors).map(([key, text]) => [key, serverText(text)]));
      return { ok: false, message: serverText(outcome.message), fieldErrors };
    },
  );
  const weekStarts = WEEK_START_DAYS.map((day) => [String(day), weekdayName(day, locale)] as const);
  const timeFormats = [["12", t("format12")], ["24", t("format24")]] as const;
  const tabLabels: Record<SettingsTab, string> = {
    profile: t("tabs.profile"),
    region: t("tabs.region"),
    appearance: t("tabs.appearance"),
    booking: t("tabs.booking"),
    security: t("tabs.security"),
    integrations: t("tabs.integrations"),
    danger: t("tabs.danger"),
  };
  const invalid = tabsWithErrors(form.errors);
  const tabs: ConfigTab<SettingsTab>[] = SETTINGS_TABS.map((tab) => ({ ...tab, label: tabLabels[tab.id], icon: ICONS[tab.id], invalid: invalid.has(tab.id) }));
  const picked = useConfigTab(tabs);
  const asked = askedSettingsTab(useSearchParams().get("tab"));
  const tab = tabs.find((x) => x.id === asked)?.id ?? picked;

  return (
    <ConfigPage crumbs={[{ label: t("title") }]} title={t("title")} tabs={<ConfigTabs label={t("title")} tabs={tabs} current={tab} />}>
      {tab === "security" ? (
        security
      ) : tab === "integrations" ? (
        integrations
      ) : tab === "danger" ? (
        <DangerZone description={t("dangerDescription")}>
          {children}
        </DangerZone>
      ) : (
        // Keyed by the language: Radix keeps the option texts it first saw in a hidden native select.
        <ConfigForm key={locale} form={form}>
          {tab === "profile" && (
            <>
              <ConfigSection id="name-heading" title={t("nameTitle")} description={t("nameDescription")}>
                <TextSetting form={form} name="name" label={t("nameLabel")} maxLength={100} required autoComplete="name" />
              </ConfigSection>
              <ConfigSection id="username-heading" title={t("addressTitle")} description={t("addressDescription")}>
                <TextSetting form={form} name="username" label={t("usernameLabel")} prefix={`${host}/`} maxLength={32} required autoComplete="off" spellCheck={false} />
              </ConfigSection>
              <ConfigSection id="email-heading" title={t("emailTitle")} description={t("emailDescription")}>
                <ConfigField name="email" label={t("emailLabel")}>
                  <Input id="email" value={profile.email} disabled readOnly className={CONFIG_FIELD_CLASS} />
                </ConfigField>
              </ConfigSection>
            </>
          )}

          {tab === "region" && (
            <>
              <ConfigSection id="zone-heading" title={t("zoneTitle")} description={t("zoneDescription")}>
                <ComboboxSetting
                  form={form}
                  name="timeZone"
                  label={t("zoneLabel")}
                  options={timeZoneOptions(timeZones, form.values.timeZone)}
                  searchPlaceholder={t("zoneSearch")}
                  emptyText={t("zoneEmpty")}
                  className="pr-36 [&>svg]:hidden"
                >
                  <ZoneClock
                    timeZone={form.values.timeZone}
                    hour12={form.values.timeFormat === "12"}
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground"
                  />
                </ComboboxSetting>
              </ConfigSection>
              <ConfigSection id="locale-heading" title={t("languageTitle")} description={t("languageDescription")}>
                <SelectSetting form={form} name="locale" label={t("languageLabel")} options={LOCALE_LABELS} />
              </ConfigSection>
              <ConfigSection id="week-heading" title={t("weekTitle")} description={t("weekDescription")}>
                <SelectSetting form={form} name="weekStart" label={t("weekLabel")} options={weekStarts} />
              </ConfigSection>
              <ConfigSection id="clock-heading" title={t("clockTitle")} description={t("clockDescription")}>
                <SelectSetting form={form} name="timeFormat" label={t("clockLabel")} options={timeFormats} />
              </ConfigSection>
            </>
          )}

          {tab === "appearance" && (
            <ConfigSection id="theme-heading" title={t("themeTitle")} description={t("themeDescription")}>
              <ThemeTiles value={form.values.theme} onValueChange={(v) => form.set("theme", v)} labelledBy="theme-heading" invalid={Boolean(form.errors.theme)} />
              {form.errors.theme && <FieldError className="text-xs">{form.errors.theme}</FieldError>}
            </ConfigSection>
          )}

          {tab === "booking" && (
            <ConfigSection id="group-heading" title={t("groupTitle")} description={t("groupDescription")}>
              <SwitchList>
                <SwitchSetting
                  form={form}
                  name="allowDynamicGroup"
                  title={t("groupSwitch")}
                  description={t("groupHint", { host, username: form.values.username || t("usernameExample") })}
                />
              </SwitchList>
            </ConfigSection>
          )}
        </ConfigForm>
      )}
    </ConfigPage>
  );
}
