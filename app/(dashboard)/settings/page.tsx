import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { DeleteAccount } from "@/features/account/components/delete-account";
import { TwoFactorSettings } from "@/features/account/components/two-factor-settings";
import { hasPassword } from "@/features/account/server/two-factor";
import { ImpersonationSecurity } from "@/features/impersonation/components/impersonation-security";
import { getInstanceSettings } from "@/features/instance/server/service";
import { AppsTab } from "@/features/settings/components/apps-tab";
import { SettingsPage } from "@/features/settings/components/settings-page";
import { listTimeZones } from "@/features/settings/schemas";
import { getProfile } from "@/features/settings/server/service";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.meta");
  return { title: t("settings") };
}

export default async function ProfileSettingsPage() {
  const user = await requireUser();
  const db = getDb();
  const [profile, withPassword, settings] = await Promise.all([getProfile(db, user.id), hasPassword(db, user.id), getInstanceSettings(db)]);
  if (!profile) notFound();
  const host = getEnv().APP_URL.replace(/\/$/, "").replace(/^https?:\/\//, "");

  return (
    <SettingsPage
      profile={profile}
      timeZones={listTimeZones()}
      host={host}
      security={
        <>
          <TwoFactorSettings enabled={Boolean(user.twoFactorEnabled)} hasPassword={withPassword} email={profile.email} required={settings.requireTwoFactor} />
          <ImpersonationSecurity userId={user.id} timeZone={profile.timeZone} hour12={profile.timeFormat === 12} />
        </>
      }
      integrations={<AppsTab userId={user.id} timeZone={profile.timeZone} hour12={profile.timeFormat === 12} />}
    >
      <DeleteAccount email={profile.email} />
    </SettingsPage>
  );
}
