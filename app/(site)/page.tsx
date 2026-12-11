import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppTile } from "@/components/brand/logo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { offersSignUp } from "@/features/auth/server/queries";
import { DEFAULT_SETTINGS } from "@/features/instance/defaults";
import { getInstanceSettings, organizationEnv } from "@/features/instance/server/service";
import { getSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  if (await getSession()) redirect("/home");
  const db = getDb();
  const [{ deleted }, settings, t, signUp] = await Promise.all([
    searchParams,
    getInstanceSettings(db),
    getTranslations("booking"),
    // Get started only where /signup makes an account; elsewhere it ends at the same sign-in. A
    // provider that can't be read (e.g. a rotated ENCRYPTION_KEY) leaves Sign in, not a 500.
    organizationEnv(db, getEnv())
      .then((env) => offersSignUp(db, env))
      .catch(() => false),
  ]);
  // The admin's own words are shown as written; only the built-in text follows the visitor's language.
  const headline = settings.landingHeadline === DEFAULT_SETTINGS.landingHeadline ? t("landing.headline") : settings.landingHeadline;
  const body = settings.landingBody === DEFAULT_SETTINGS.landingBody ? t("landing.body") : settings.landingBody;
  return (
    // On a phone the card is the page, as on every signed-out page (docs/04-development/ui-shell.md).
    <main className="flex flex-1 flex-col items-center gap-4 bg-muted text-center medium:px-4 medium:py-12">
      {deleted && (
        <Alert className="w-auto max-medium:mx-4 max-medium:mt-4">
          <AlertDescription>{t("landing.deleted")}</AlertDescription>
        </Alert>
      )}
      <div
        data-public-card
        className="flex w-full max-w-[560px] flex-col items-center gap-4 rounded-xl border border-border bg-card p-6 max-medium:flex-1 max-medium:justify-center max-medium:rounded-none max-medium:border-x-0"
      >
        <AppTile />
        <h1 data-type-exception className="text-xl font-semibold">{headline}</h1>
        <p className="whitespace-pre-line text-muted-foreground">{body}</p>
        <div className="flex gap-2 pt-2">
          {signUp && (
            <Button asChild size="lg">
              <Link href="/signup">{t("landing.getStarted")}</Link>
            </Button>
          )}
          <Button asChild variant={signUp ? "outline" : "default"} size="lg">
            <Link href="/login">{t("landing.signIn")}</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
