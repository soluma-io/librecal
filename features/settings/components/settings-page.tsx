"use client";

import { CalendarDays, Globe, Moon, TriangleAlert, User } from "lucide-react";
import type { ReactNode } from "react";
import { ComboboxSetting, ConfigField, ConfigForm, CONFIG_FIELD_CLASS, DangerZone, SelectSetting, SwitchList, SwitchSetting, TextSetting } from "@/components/config-fields";
import { ConfigPage, ConfigSection } from "@/components/config-page";
import { type ConfigTab, ConfigTabs, useConfigTab } from "@/components/config-tabs";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { timeZoneOptions } from "@/components/ui/combobox";
import { fromActionState } from "@/lib/autosave";
import { useAutosave } from "@/lib/use-autosave";
import { SETTINGS_TABS, type SettingsTab, tabsWithErrors } from "../sections";
import type { Profile } from "../server/service";
import { saveSettingsAction } from "../server/actions";
import { ThemeTiles, ZoneClock } from "./preference-controls";

const ICONS = { profile: User, region: Globe, appearance: Moon, booking: CalendarDays, danger: TriangleAlert } as const;
const WEEK_START_LABELS = [["0", "Sunday"], ["1", "Monday"], ["6", "Saturday"]] as const;
const LOCALE_LABELS: Record<string, string> = { en: "English", tr: "Türkçe" };
const TIME_FORMAT_LABELS = [["12", "12-hour (2:30 PM)"], ["24", "24-hour (14:30)"]] as const;

type Values = {
  name: string; username: string; timeZone: string; locale: string; weekStart: string; timeFormat: string;
  theme: string; allowDynamicGroup: boolean;
};

/**
 * The Settings page (rule 13): Account / Settings, five tabs, one column; each setting saves as it
 * changes. Only the changed setting is sent, so a username that is refused (taken, reserved) stays
 * in its field with the reason under it and never holds back the others.
 */
export function SettingsPage({ profile, timeZones, host, children }: {
  profile: Profile;
  timeZones: string[];
  /** Public host shown before the username, e.g. "cal.example.com". */
  host: string;
  /** The account's deletion (its own confirm and form), for the Danger zone. */
  children: ReactNode;
}) {
  const form = useAutosave<Values>(
    {
      name: profile.name,
      username: profile.username ?? "",
      timeZone: profile.timeZone,
      locale: profile.locale,
      weekStart: String(profile.weekStart),
      timeFormat: String(profile.timeFormat),
      theme: profile.theme,
      allowDynamicGroup: profile.allowDynamicGroup,
    },
    async (values, field) => fromActionState(await saveSettingsAction({ [field]: values[field] })),
  );
  const invalid = tabsWithErrors(form.errors);
  const tabs: ConfigTab<SettingsTab>[] = SETTINGS_TABS.map((t) => ({ ...t, icon: ICONS[t.id], invalid: invalid.has(t.id) }));
  const tab = useConfigTab(tabs);

  return (
    <ConfigPage crumbs={[{ label: "Account" }, { label: "Settings" }]} title="Settings" tabs={<ConfigTabs label="Settings" tabs={tabs} current={tab} />}>
      {tab === "danger" ? (
        <DangerZone description="Deletes your account, its schedules, event types and bookings. Upcoming bookings are cancelled and invitees told. You type your email to confirm.">
          {children}
        </DangerZone>
      ) : (
        <ConfigForm form={form}>
          {tab === "profile" && (
            <>
              <ConfigSection id="name-heading" title="Name" description="How people see you when they book.">
                <TextSetting form={form} name="name" label="Name" maxLength={100} required autoComplete="name" />
              </ConfigSection>
              <ConfigSection id="username-heading" title="Booking page address" description="Your username is the end of your booking page's address.">
                <TextSetting form={form} name="username" label="Username" prefix={`${host}/`} maxLength={32} required autoComplete="off" spellCheck={false} />
              </ConfigSection>
              <ConfigSection id="email-heading" title="Email" description="The address you sign in with; bookings and reminders go there.">
                <ConfigField name="email" label="Email">
                  <Input id="email" value={profile.email} disabled readOnly className={CONFIG_FIELD_CLASS} />
                </ConfigField>
              </ConfigSection>
            </>
          )}

          {tab === "region" && (
            <>
              <ConfigSection id="zone-heading" title="Time zone" description="Your availability and bookings are shown in it. Your booking page opens in each invitee's own.">
                <ComboboxSetting
                  form={form}
                  name="timeZone"
                  label="Time zone"
                  options={timeZoneOptions(timeZones, form.values.timeZone)}
                  searchPlaceholder="Search time zones…"
                  emptyText="No time zone found."
                  className="pr-36 [&>svg]:hidden"
                >
                  <ZoneClock
                    timeZone={form.values.timeZone}
                    hour12={form.values.timeFormat === "12"}
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground"
                  />
                </ComboboxSetting>
              </ConfigSection>
              <ConfigSection id="locale-heading" title="Language" description="For the app and the emails you get.">
                <SelectSetting form={form} name="locale" label="Language" options={LOCALE_LABELS} />
              </ConfigSection>
              <ConfigSection id="week-heading" title="Week starts on" description="In calendars and availability.">
                <SelectSetting form={form} name="weekStart" label="First day" options={WEEK_START_LABELS} />
              </ConfigSection>
              <ConfigSection id="clock-heading" title="Time format" description="How times are written.">
                <SelectSetting form={form} name="timeFormat" label="Clock" options={TIME_FORMAT_LABELS} />
              </ConfigSection>
            </>
          )}

          {tab === "appearance" && (
            <ConfigSection id="theme-heading" title="Theme" description="Light, dark, or as your device is set. Only changes how the dashboard looks to you.">
              <ThemeTiles value={form.values.theme} onValueChange={(v) => form.set("theme", v)} labelledBy="theme-heading" invalid={Boolean(form.errors.theme)} />
              {form.errors.theme && <FieldError className="text-xs">{form.errors.theme}</FieldError>}
            </ConfigSection>
          )}

          {tab === "booking" && (
            <ConfigSection id="group-heading" title="Group bookings" description="Whether others can add you to a booking with several hosts.">
              <SwitchList>
                <SwitchSetting
                  form={form}
                  name="allowDynamicGroup"
                  title="Allow group bookings with you"
                  description={`Teammates can be booked together with you, e.g. ${host}/${form.values.username || "you"}+teammate, on your default schedule.`}
                />
              </SwitchList>
            </ConfigSection>
          )}
        </ConfigForm>
      )}
    </ConfigPage>
  );
}
