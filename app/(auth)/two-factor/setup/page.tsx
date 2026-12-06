import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { TwoFactorSetupCard } from "@/features/account/components/two-factor-setup-card";
import { hasPassword } from "@/features/account/server/two-factor";
import { requireSignedIn } from "@/lib/auth/session";
import { safeRedirectPath } from "@/lib/security/redirect";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("twoFactor.setup"))("metadata") };
}

/**
 * Where requireUser sends a member when the instance requires two-factor and they have none. Only
 * a signed-in member reaches it (requireSignedIn, without that requirement); once set up, they go on.
 */
export default async function TwoFactorSetupPage({ searchParams }: PageProps<"/two-factor/setup">) {
  const next = safeRedirectPath((await searchParams).next);
  const user = await requireSignedIn();
  if (user.twoFactorEnabled) redirect(next);
  return <TwoFactorSetupCard email={user.email} hasPassword={await hasPassword(getDb(), user.id)} next={next} />;
}
