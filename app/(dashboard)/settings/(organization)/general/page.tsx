import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { GeneralForm } from "@/features/instance/components/organization-forms";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { listTimeZones } from "@/features/settings/schemas";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.nav.sections"))("general") };
}

/** Settings > General (admins): the instance's default language and the defaults of new accounts. */
export default async function GeneralSettingsPage() {
  const settings = await loadInstanceSettings(getDb());
  return (
    <SettingsFrame>
      <GeneralForm settings={settings} timeZones={listTimeZones()} serverDefaultLocale={getEnv().DEFAULT_LOCALE ?? "en"} />
    </SettingsFrame>
  );
}
