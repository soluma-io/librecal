import { headers } from "next/headers";
import type { ReactNode } from "react";
import { SourceFooter } from "@/components/source-footer";
import { SITE_NAMESPACES } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/provider";

/** Public pages (home, booking pages, confirmations, forms): the source footer, except when embedded. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const embedded = (await headers()).get("x-opencal-embed") === "1";
  return (
    <I18nProvider namespaces={SITE_NAMESPACES}>
      {children}
      {!embedded && <SourceFooter />}
    </I18nProvider>
  );
}
