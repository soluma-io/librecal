import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import type { Locale, Namespace } from "./config";
import { pickMessages } from "./messages";
import { serverTextTable } from "./server-text";
import { ServerTextProvider } from "./server-text-client";

/** Ships only the given namespaces (and their server text) to the client. */
export async function I18nProvider({ namespaces, children }: { namespaces: readonly Namespace[]; children: React.ReactNode }) {
  const locale = (await getLocale()) as Locale;
  return (
    <NextIntlClientProvider locale={locale} messages={pickMessages(locale, namespaces)}>
      <ServerTextProvider table={serverTextTable(locale, namespaces)}>{children}</ServerTextProvider>
    </NextIntlClientProvider>
  );
}
