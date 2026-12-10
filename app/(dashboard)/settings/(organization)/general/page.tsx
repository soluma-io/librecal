import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { requireOrganization } from "@/db/tenant";
import { viewerPrefs } from "@/features/apps/components/viewer-time";
import { DomainsSection } from "@/features/domains/components/domains-section";
import { loadDomainsSection } from "@/features/domains/server/loader";
import { GeneralForm } from "@/features/instance/components/organization-forms";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { listTimeZones } from "@/features/settings/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.nav.sections"))("general") };
}

const PATH = "/settings/general";

/**
 * Settings > General (admins): the instance's default language and the defaults of new accounts,
 * then, on a server with several organizations, the organization's domains (ADR-0023, Stage 7)
 * with their sheets addressed on this page. A server with one organization has no Domains section.
 */
export default async function GeneralSettingsPage({ searchParams }: PageProps<"/settings/general">) {
  // The layout checks too, but a layout does not re-run on client navigation.
  const admin = await requireAdmin();
  const db = getDb();
  const [settings, domains] = await Promise.all([loadInstanceSettings(db), loadDomainsSection(await requireOrganization(), await searchParams)]);
  const prefs = domains && (await viewerPrefs(db, admin.id));
  return (
    <SettingsFrame>
      <GeneralForm settings={settings} timeZones={listTimeZones()} serverDefaultLocale={getEnv().DEFAULT_LOCALE ?? "en"} />
      {domains && prefs && <DomainsSection data={domains} prefs={prefs} path={PATH} />}
    </SettingsFrame>
  );
}
