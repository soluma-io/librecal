import { createTranslator } from "use-intl/core";
import type { Locale, Namespace } from "./config";
import { MESSAGES } from "./messages";

/** A translator for code outside React and Next (the pg-boss worker renders emails with it). */
export function translator(locale: Locale, namespace: Namespace) {
  return createTranslator({ locale, messages: MESSAGES[locale], namespace });
}
