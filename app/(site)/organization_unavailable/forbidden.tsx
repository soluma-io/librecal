import { getTranslations } from "next-intl/server";

/**
 * The notice of an organization the platform suspended or cancelled: what `forbidden()` in this
 * segment's page renders, with status 403 (see the page).
 */
export default async function OrganizationUnavailable() {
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
