"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerText } from "@/lib/i18n/server-text-client";
import { TriggerCheckboxes } from "./trigger-checkboxes";

const DEFAULT_TRIGGERS = ["BOOKING_CREATED", "BOOKING_CANCELLED", "BOOKING_RESCHEDULED"];
/** Radix Select items can't have an empty value; "all event types" submits "" as before. */
const ALL_EVENT_TYPES = "__all";
/** An address, not a sentence: the same in every language. */
const URL_EXAMPLE = "https://example.com/hooks/librecal";

export type WebhookFieldsProps = {
  /** An existing hook: its address and scope are read-only (they are set when it is made). */
  hook: { url: string; triggers: readonly string[]; scope: string } | null;
  /** Personal scope only; team webhooks cover all of the team's event types (API-001). */
  eventTypes?: readonly { id: string; title: string }[];
  allowPrivate: boolean;
  errors: Partial<Record<string, string>>;
};

/** The sheet's fields: Endpoint URL, Event types (scope), Triggers, Signing secret. The sheet's footer submits them. */
export function WebhookFields({ hook, eventTypes, allowPrivate, errors }: WebhookFieldsProps) {
  const t = useTranslations("automation.webhooks.sheet");
  const serverText = useServerText();
  const [eventTypeId, setEventTypeId] = useState(ALL_EVENT_TYPES);
  return (
    <div className="flex flex-col gap-4">
      <FormField
        label={t("endpointUrl")}
        htmlFor="webhook-url"
        error={serverText(errors.url)}
        hint={hook ? undefined : allowPrivate ? t("hintPrivate") : t("hintPublic")}
      >
        <Input
          id="webhook-url"
          name={hook ? undefined : "url"}
          type="url"
          inputMode="url"
          placeholder={URL_EXAMPLE}
          required={!hook}
          maxLength={2048}
          readOnly={Boolean(hook)}
          defaultValue={hook?.url}
          aria-invalid={Boolean(errors.url)}
          aria-describedby={errors.url ? "webhook-url-error" : undefined}
        />
      </FormField>
      {hook ? (
        <FormField label={t("eventTypes")} htmlFor="webhook-event-type">
          <Input id="webhook-event-type" readOnly value={hook.scope} />
        </FormField>
      ) : (
        eventTypes && (
          <FormField label={t("eventTypes")} htmlFor="webhook-event-type" error={serverText(errors.eventTypeId)}>
            <input type="hidden" name="eventTypeId" value={eventTypeId === ALL_EVENT_TYPES ? "" : eventTypeId} />
            <Select value={eventTypeId} onValueChange={setEventTypeId}>
              <SelectTrigger id="webhook-event-type" className="w-full" aria-invalid={errors.eventTypeId ? true : undefined}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_EVENT_TYPES}>{t("allMine")}</SelectItem>
                {eventTypes.map((et) => (
                  <SelectItem key={et.id} value={et.id}>
                    {et.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        )
      )}
      <TriggerCheckboxes idPrefix={hook ? "webhook-edit" : "webhook-new"} selected={hook ? hook.triggers : DEFAULT_TRIGGERS} error={errors.triggers} />
      <FormField label={t("signingSecret")} htmlFor="webhook-secret" hint={t("signingHint")}>
        <Input id="webhook-secret" readOnly value={hook ? "whsec_••••••••••••" : t("secretPending")} />
      </FormField>
    </div>
  );
}
