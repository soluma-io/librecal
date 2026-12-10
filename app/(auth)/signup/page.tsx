import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db/client";
import { SignupForm } from "@/features/auth/components/auth-forms";
import { effectiveSignupMode, isSignupOpen, singleSignOn, visibleSocialProviders } from "@/features/auth/server/queries";
import { organizationEnv } from "@/features/instance/server/service";
import { getSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { withLangParam } from "@/lib/i18n/links";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.metadata"))("signup") };
}

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  if (await getSession()) redirect("/home");
  const db = getDb();
  // The organization's sign-up mode and OIDC-only choice, else the server's variables.
  const env = await organizationEnv(db, getEnv());
  const sso = singleSignOn(env);
  // The OIDC provider decides who has an account, whatever the sign-up mode (AUTH-007).
  if (env.OIDC_ONLY) return <SignupForm providers={[]} sso={sso} emailSignIn={false} />;
  if (!(await isSignupOpen(db, env))) {
    if (sso) return <SignupForm providers={[]} sso={sso} emailSignIn={false} />;
    const mode = await effectiveSignupMode(db, env);
    const [t, { lang }] = await Promise.all([getTranslations("auth.signup"), searchParams]);
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 data-type-exception className="text-xl font-semibold">{t("closedTitle")}</h1>
          </CardTitle>
          <CardDescription>
            {mode === "invite_only" ? t("closedInviteOnly") : t("closedNoAccounts")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="link" className="px-0">
            <Link href={withLangParam("/login", typeof lang === "string" ? lang : null)}>{t("toSignIn")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return <SignupForm providers={await visibleSocialProviders(db, env)} sso={sso} />;
}
