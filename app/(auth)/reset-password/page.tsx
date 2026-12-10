import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { ResetPasswordForm } from "@/features/auth/components/auth-forms";
import { organizationEnv } from "@/features/instance/server/service";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.metadata"))("resetPassword") };
}

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  // OIDC-only (the organization's choice, else OIDC_ONLY): the server refuses password resets, so
  // an older link leads to sign-in instead.
  if ((await organizationEnv(getDb(), getEnv())).OIDC_ONLY) redirect("/login");
  const { token, error } = await searchParams;
  const valid = typeof token === "string" && !error;
  return <ResetPasswordForm token={valid ? token : null} />;
}
