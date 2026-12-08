import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { countWithoutTwoFactor, signupsSince } from "@/features/admin-users/server/service";
import { enabledSocialProviders } from "@/features/auth/server/queries";
import { AccessForm } from "@/features/instance/components/organization-forms";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.nav.sections"))("access") };
}

/** Settings > Access (admins): sign-ups, sign-in buttons and the two-factor rule. */
export default async function AccessSettingsPage() {
  // The layout checks too, but a layout does not re-run on client navigation.
  await requireAdmin();
  const db = getDb();
  const env = getEnv();
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [settings, signupsThisMonth, withoutTwoFactor] = await Promise.all([loadInstanceSettings(db), signupsSince(db, monthStart), countWithoutTwoFactor(db)]);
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
    </SettingsFrame>
  );
}
