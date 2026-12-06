import { headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { cache } from "react";
import { getSession } from "@/lib/auth/session";
import { LANG_HEADER, type Locale } from "./config";
import { MESSAGES } from "./messages";
import { matchLocale, resolveLocale } from "./resolve";

/** The request's locale: ?lang (via proxy.ts), the user's language, Accept-Language, then English. */
export const requestLocale = cache(async (): Promise<Locale> => {
  const h = await headers();
  const session = await getSession().catch(() => null);
  return resolveLocale({ param: h.get(LANG_HEADER), userLocale: session?.user.locale, acceptLanguage: h.get("accept-language") });
});

export default getRequestConfig(async ({ locale: override }) => {
  const locale = matchLocale(override) ?? (await requestLocale());
  const session = await getSession().catch(() => null);
  return { locale, messages: MESSAGES[locale], timeZone: session?.user.timeZone ?? "UTC" };
});
