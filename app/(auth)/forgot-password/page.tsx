import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { ForgotPasswordForm } from "@/features/auth/components/auth-forms";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.metadata"))("forgotPassword") };
}

export default function ForgotPasswordPage() {
  // OIDC_ONLY: passwords are not used; the provider handles forgotten passwords.
  if (getEnv().OIDC_ONLY) redirect("/login");
  return <ForgotPasswordForm />;
}
