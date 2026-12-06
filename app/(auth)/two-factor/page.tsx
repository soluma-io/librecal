import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { TwoFactorChallengeForm } from "@/features/auth/components/two-factor-form";
import { getSession } from "@/lib/auth/session";
import { safeRedirectPath } from "@/lib/security/redirect";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("twoFactor.challenge"))("title") };
}

/** Sign-in, second step: reached after a password or an email link when two-factor is on. */
export default async function TwoFactorPage({ searchParams }: PageProps<"/two-factor">) {
  const next = safeRedirectPath((await searchParams).next);
  const session = await getSession();
  if (session && !session.user.disabledAt) redirect(next);
  return <TwoFactorChallengeForm next={next} />;
}
