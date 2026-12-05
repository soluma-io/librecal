import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { DeleteAccount } from "@/features/account/components/delete-account";
import { SettingsPage } from "@/features/settings/components/settings-page";
import { listTimeZones } from "@/features/settings/schemas";
import { getProfile } from "@/features/settings/server/service";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Settings" };

export default async function ProfileSettingsPage() {
  const user = await requireUser();
  const profile = await getProfile(getDb(), user.id);
  if (!profile) notFound();
  const host = getEnv().APP_URL.replace(/\/$/, "").replace(/^https?:\/\//, "");

  return (
    <SettingsPage profile={profile} timeZones={listTimeZones()} host={host}>
      <DeleteAccount email={profile.email} />
    </SettingsPage>
  );
}
