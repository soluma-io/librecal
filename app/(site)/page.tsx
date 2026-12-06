import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppTile } from "@/components/brand/logo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { DEFAULT_SETTINGS } from "@/features/instance/defaults";
import { getInstanceSettings } from "@/features/instance/server/service";
import { getSession } from "@/lib/auth/session";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  if (await getSession()) redirect("/dashboard");
  const [{ deleted }, settings, t] = await Promise.all([
    searchParams,
    getInstanceSettings(getDb()),
    getTranslations("booking"),
  ]);
  // The admin's own words are shown as written; only the built-in text follows the visitor's language.
  const headline = settings.landingHeadline === DEFAULT_SETTINGS.landingHeadline ? t("landing.headline") : settings.landingHeadline;
  const body = settings.landingBody === DEFAULT_SETTINGS.landingBody ? t("landing.body") : settings.landingBody;
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-muted px-4 py-12 text-center">
      {deleted && (
        <Alert className="w-auto">
          <AlertDescription>{t("landing.deleted")}</AlertDescription>
        </Alert>
      )}
      <div className="flex w-full max-w-[560px] flex-col items-center gap-4 rounded-xl border border-border bg-card p-6">
        <AppTile />
        <h1 data-type-exception className="text-xl font-semibold">{headline}</h1>
        <p className="whitespace-pre-line text-muted-foreground">{body}</p>
      <div className="flex gap-2 pt-2">
        <Button asChild size="lg">
          <Link href="/signup">{t("landing.getStarted")}</Link>
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link href="/login">{t("landing.signIn")}</Link>
        </Button>
      </div>
      </div>
    </main>
  );
}
