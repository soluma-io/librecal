import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PAGE_CLASS } from "@/components/page-header";
import { getDb } from "@/db/client";
import { DeleteAccount } from "@/features/account/components/delete-account";
import { ProfileForm } from "@/features/settings/components/profile-form";
import { listTimeZones } from "@/features/settings/schemas";
import { resolveSettingsSection } from "@/features/settings/sections";
import { getProfile } from "@/features/settings/server/service";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Settings" };

export default async function ProfileSettingsPage({ searchParams }: PageProps<"/settings/profile">) {
  const user = await requireUser();
  const profile = await getProfile(getDb(), user.id);
  if (!profile) notFound();
  const host = getEnv().APP_URL.replace(/\/$/, "").replace(/^https?:\/\//, "");
  const section = resolveSettingsSection((await searchParams).section);

  return (
    <div className={PAGE_CLASS}>
      <ProfileForm profile={profile} timeZones={listTimeZones()} host={host} isAdmin={user.role === "admin"} section={section}>
        <DeleteAccount email={profile.email} />
      </ProfileForm>
    </div>
  );
}
