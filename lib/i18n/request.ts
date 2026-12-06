import { headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { cache } from "react";
import { getDb } from "@/db/client";
import { getInstanceSettings } from "@/features/instance/server/service";
import { getEnv } from "@/lib/env";
import { getSession } from "@/lib/auth/session";
import { LANG_HEADER, type Locale } from "./config";
import { MESSAGES } from "./messages";
import { defaultLocale, matchLocale, resolveLocale } from "./resolve";

/** The language for visitors who ask for none we have: the admin's choice, then DEFAULT_LOCALE, then English. */
export const instanceDefaultLocale = cache(async (): Promise<Locale> =>
  defaultLocale((await getInstanceSettings(getDb())).defaultLocale, getEnv().DEFAULT_LOCALE),
);

/** The request's locale: ?lang (via proxy.ts), the user's language, Accept-Language, then English. */
export const requestLocale = cache(async (): Promise<Locale> => {
  const h = await headers();
  const session = await getSession().catch(() => null);
  return resolveLocale({ param: h.get(LANG_HEADER), userLocale: session?.user.locale, acceptLanguage: h.get("accept-language"),
    instanceDefault: (await getInstanceSettings(getDb())).defaultLocale,
    envDefault: getEnv().DEFAULT_LOCALE,
  });
});

export default getRequestConfig(async ({ locale: override }) => {
  const locale = matchLocale(override) ?? (await requestLocale());
  const session = await getSession().catch(() => null);
  return { locale, messages: MESSAGES[locale], timeZone: session?.user.timeZone ?? "UTC" };
});
