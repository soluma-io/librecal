/**
 * The Settings page's tabs, in order (`?tab=<id>`; none is Profile), and the tab of each saved field.
 * Integrations was "Apps" before 0.13, so `?tab=apps` still opens it.
 */
export const SETTINGS_TABS = [
  { id: "profile", label: "Profile" },
  { id: "region", label: "Region & time" },
  { id: "appearance", label: "Appearance" },
  { id: "booking", label: "Booking" },
  { id: "security", label: "Security" },
  { id: "integrations", label: "Integrations" },
  { id: "danger", label: "Danger zone" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

const FIELD_TAB: Record<string, SettingsTab> = {
  name: "profile",
  username: "profile",
  timeZone: "region",
  locale: "region",
  weekStart: "region",
  timeFormat: "region",
  theme: "appearance",
  allowDynamicGroup: "booking",
};

/** The tabs holding a field whose save was refused, so the tab can say so. */
export function tabsWithErrors(errors: Partial<Record<string, string>>): Set<SettingsTab> {
  return new Set(Object.keys(errors).flatMap((field) => (FIELD_TAB[field] ? [FIELD_TAB[field]] : [])));
}

/** The tab an address asks for, with the old names of renamed tabs read as the new ones. */
export function askedSettingsTab(asked: string | null): string | null {
  return asked === "apps" ? "integrations" : asked;
}
