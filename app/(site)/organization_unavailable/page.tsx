import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { UNAVAILABLE_HEADER } from "@/lib/tenant/mode";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("booking.unavailable");
  return { title: t("title"), robots: { index: false } };
}

/**
 * Shown in place of every page of an organization the platform suspended or cancelled (ADR-0023,
 * Stage 5): its booking pages, its sign-in and its dashboard alike. `proxy.ts` rewrites to it and
 * marks the request; reached any other way, the page does not exist.
 */
export default async function OrganizationUnavailablePage() {
  if ((await headers()).get(UNAVAILABLE_HEADER) !== "1") notFound();
  const t = await getTranslations("booking.unavailable");
  return (
    <main className="flex flex-1 flex-col items-center bg-muted medium:px-4 medium:py-12">
      <div
        data-public-card
        className="flex w-full max-w-[560px] flex-col gap-2 rounded-xl border border-border bg-card p-6 max-medium:flex-1 max-medium:rounded-none max-medium:border-x-0"
      >
        <h1 data-type-exception className="text-xl font-semibold">
          {t("heading")}
        </h1>
        <p className="text-muted-foreground">{t("body")}</p>
      </div>
    </main>
  );
}
