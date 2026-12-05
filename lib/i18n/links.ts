import { LANG_PARAM } from "./config";
import { matchLocale } from "./resolve";

/** Keeps `?lang=<supported>` on an internal href; any other href is returned unchanged. */
export function withLangParam(href: string, lang: string | null | undefined): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const locale = matchLocale(lang);
  if (!locale) return href;
  const url = new URL(href, "http://i18n.invalid");
  url.searchParams.set(LANG_PARAM, locale);
  return `${url.pathname}${url.search}${url.hash}`;
}
