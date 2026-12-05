/** The Settings page's sections, in order; the page shows one at a time (`?section=<key>`). */
export const SETTINGS_SECTIONS = [
  { key: "profile", label: "Profile" },
  { key: "region", label: "Region and time" },
  { key: "appearance", label: "Appearance" },
  { key: "booking", label: "Booking" },
  { key: "danger", label: "Delete account" },
] as const;

export type SettingsSectionKey = (typeof SETTINGS_SECTIONS)[number]["key"];

/** The section a `?section=` value names; anything else shows the first. */
export function resolveSettingsSection(value: string | string[] | undefined): SettingsSectionKey {
  const key = Array.isArray(value) ? value[0] : value;
  return SETTINGS_SECTIONS.find((s) => s.key === key)?.key ?? SETTINGS_SECTIONS[0].key;
}

/** The section each saved field sits in. */
const FIELD_SECTION: Record<string, SettingsSectionKey> = {
  name: "profile",
  username: "profile",
  timeZone: "region",
  locale: "region",
  weekStart: "region",
  timeFormat: "region",
  theme: "appearance",
  allowDynamicGroup: "booking",
};

/** The sections holding a field the server rejected, in page order. */
export function sectionsWithErrors(fieldErrors: Partial<Record<string, string>>): SettingsSectionKey[] {
  const hit = new Set(Object.keys(fieldErrors).map((field) => FIELD_SECTION[field]));
  return SETTINGS_SECTIONS.map((s) => s.key).filter((key) => hit.has(key));
}
