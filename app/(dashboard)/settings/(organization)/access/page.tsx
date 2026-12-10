import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { countWithoutTwoFactor, signupsSince } from "@/features/admin-users/server/service";
import { enabledSocialProviders } from "@/features/auth/server/queries";
import { BlocklistSection } from "@/features/blocklist/components/blocklist-section";
import { loadBlocklistSection } from "@/features/blocklist/server/loader";
import { AccessForm } from "@/features/instance/components/organization-forms";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { SsoSection } from "@/features/sso/components/sso-section";
import { loadSsoSection } from "@/features/sso/server/load";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.nav.sections"))("access") };
}

const PATH = "/settings/access";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Settings > Access (admins): sign-ups, sign-in buttons and the two-factor rule, then single sign-on
 * (AUTH-007) and the blocklist (ADM-015), each with its side panel addressed on this page.
 */
export default async function AccessSettingsPage({ searchParams }: PageProps<"/settings/access">) {
  // The layout checks too, but a layout does not re-run on client navigation.
  const admin = await requireAdmin();
  const params = await searchParams;
  const db = getDb();
  const env = getEnv();
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [settings, signupsThisMonth, withoutTwoFactor, sso, blocklist] = await Promise.all([
    loadInstanceSettings(db),
    signupsSince(db, monthStart),
    countWithoutTwoFactor(db),
    loadSsoSection(db, { id: admin.id, role: admin.role ?? "user", name: admin.name, email: admin.email }, {
      appUrl: env.APP_URL, // SAML's ACS and metadata URLs, as features/sso/server/actions.ts
      oidcOnly: env.OIDC_ONLY,
      sheet: one(params.sheet),
    }),
    loadBlocklistSection(db, admin.id, params),
  ]);
  return (
    <SettingsFrame>
      <AccessForm
        settings={settings}
        envSignupMode={env.SIGNUP_MODE}
        providers={enabledSocialProviders(env)}
        signupsThisMonth={signupsThisMonth}
        withoutTwoFactor={withoutTwoFactor}
        oidcOnly={env.OIDC_ONLY}
      />
      <SsoSection data={sso} baseHref={PATH} />
      <BlocklistSection data={blocklist} place={{ path: PATH }} />
    </SettingsFrame>
  );
}
