import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { getInstanceSettings } from "@/features/instance/server/service";
import { getEnv } from "@/lib/env";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("booking.meta"))("about") };
}

/**
 * Always-available source offer (AGPL-3.0 §13, ADR-0001), whatever the footer settings are.
 */
export default async function AboutPage() {
  const [settings, t] = await Promise.all([getInstanceSettings(getDb()), getTranslations("booking")]);
  const sourceUrl = getEnv().SOURCE_URL;
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-muted px-4 py-12">
      <div className="flex w-full max-w-[560px] flex-col gap-4 rounded-xl border border-border bg-card p-6">
      <h1 data-type-exception className="text-xl font-semibold">{settings.appName}</h1>
      <p className="text-muted-foreground">{settings.description}</p>
      <p>
        {t.rich("about.source", {
          appName: settings.appName,
          url: sourceUrl,
          link: (chunks) => (
            <a href={sourceUrl} className="text-foreground underline underline-offset-4" rel="noopener">
              {chunks}
            </a>
          ),
        })}
      </p>
      </div>
    </main>
  );
}
