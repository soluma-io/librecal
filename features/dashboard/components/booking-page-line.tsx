import { useTranslations } from "next-intl";
import { CopyButton } from "./copy-button";
import { ROW_ACTION_CLASS } from "./needs-row";

/**
 * "Your booking page": the public link, opening in a new tab, and a button that copies it. A row with
 * an action like every Home row: Copy link beside the link from 600 px, under it on a phone.
 */
export function BookingPageLine({ url }: { url: string }) {
  const t = useTranslations("shell.home.bookingPage");
  const shown = url.replace(/^https?:\/\//, "");
  return (
    <section aria-labelledby="booking-page-title" data-home="booking-page" className="flex flex-col">
      <h2 id="booking-page-title" className="flex h-8 items-center text-[13px] font-semibold">
        {t("title")}
      </h2>
      <div className="flex min-h-12 flex-col gap-2 border-y border-border px-2 py-2 medium:flex-row medium:items-center medium:gap-3">
        <div data-row-text className="flex min-w-0 flex-1">
          <a href={url} target="_blank" rel="noopener" className="min-w-0 truncate text-sm underline-offset-4 hover:underline" title={url}>
            {shown}
          </a>
        </div>
        <div data-row-action className="flex shrink-0">
          <CopyButton value={url} variant="outline" className={ROW_ACTION_CLASS} copiedMessage={t("copied")}>
            {t("copy")}
          </CopyButton>
        </div>
      </div>
    </section>
  );
}
