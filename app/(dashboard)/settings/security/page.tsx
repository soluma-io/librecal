import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { TwoFactorSettings } from "@/features/account/components/two-factor-settings";
import { hasPassword } from "@/features/account/server/two-factor";
import { getInstanceSettings } from "@/features/instance/server/service";
import { SettingsFrame } from "@/features/settings/components/settings-frame";
import { getProfile } from "@/features/settings/server/service";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings.nav.sections"))("security") };
}

/** Settings > Security: the person's own two-factor sign-in. */
export default async function SecurityPage() {
  const user = await requireUser();
  const db = getDb();
  const [profile, withPassword, settings] = await Promise.all([getProfile(db, user.id), hasPassword(db, user.id), getInstanceSettings(db)]);
  if (!profile) notFound();
  return (
    <SettingsFrame>
      <TwoFactorSettings enabled={Boolean(user.twoFactorEnabled)} hasPassword={withPassword} email={profile.email} required={settings.requireTwoFactor} />
    </SettingsFrame>
  );
}
