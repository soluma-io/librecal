import { SUBSCRIBABLE_TRIGGERS, type SubscribableTrigger } from "../payload";

type Group = "triggers" | "triggerLog" | "triggerShort";
/** `getTranslations("automation.webhooks")` or `useTranslations("automation.webhooks")`. */
export type TriggerT = (key: `${Group}.${SubscribableTrigger}`) => string;

/**
 * Each subscribable trigger's name in the page's language: `triggers` for the checkboxes, `triggerLog` for the
 * delivery log (no note) and `triggerShort` for a hook's row. The event names in payloads stay English.
 */
export function triggerNames(t: TriggerT, group: Group): Record<SubscribableTrigger, string> {
  return Object.fromEntries(SUBSCRIBABLE_TRIGGERS.map((trigger) => [trigger, t(`${group}.${trigger}`)])) as Record<SubscribableTrigger, string>;
}
