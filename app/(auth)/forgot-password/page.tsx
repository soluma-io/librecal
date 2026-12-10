import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { ForgotPasswordForm } from "@/features/auth/components/auth-forms";
import { organizationEnv } from "@/features/instance/server/service";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.metadata"))("forgotPassword") };
}

export default async function ForgotPasswordPage() {
  // OIDC-only (the organization's choice, else OIDC_ONLY): passwords are not used; the provider
  // handles forgotten passwords.
  if ((await organizationEnv(getDb(), getEnv())).OIDC_ONLY) redirect("/login");
  return <ForgotPasswordForm />;
}
