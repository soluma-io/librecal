import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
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
 * a signed-in member reaches it (requireSignedIn, without that requirement). It never redirects by
 * itself once two-factor is on: turning it on starts a new session, and Next.js re-renders this
 * page with it before the backup codes are shown. The card goes on to `next` after they are saved.
 */
export default async function TwoFactorSetupPage({ searchParams }: PageProps<"/two-factor/setup">) {
  const next = safeRedirectPath((await searchParams).next);
  const user = await requireSignedIn();
  return <TwoFactorSetupCard enabled={Boolean(user.twoFactorEnabled)} email={user.email} hasPassword={await hasPassword(getDb(), user.id)} next={next} />;
}
