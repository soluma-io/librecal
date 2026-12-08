"use client";

import { useTranslations } from "next-intl";
import { FormField } from "@/components/form-field";
import { FieldRow } from "@/components/section-layout";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTimeZones } from "@/lib/use-time-zones";
import { PaymentSettings } from "../../components/payment-settings";
import { QuestionsEditor } from "../../components/questions-editor";
import { EVENT_NAME_VARIABLES, type Question } from "../../schemas";
import { useEditorState } from "../state";
import { Check, NumberInput, OptionalNumberInput } from "./controls";

/** The default name of a calendar event (a title is data, so it stays English). */
export const DEFAULT_EVENT_NAME = "{event} between {host} and {attendee}";

/** Radix SelectItem values must be non-empty; stands in for "Off". */
const OFF = "__off";

/** Booking form: the questions after name and email, and how many guests a booker may add. */
export function BookingFormFields() {
  const { form, set, errors } = useEditorState();
  const t = useTranslations("eventTypes");
  return (
    <>
      <div className="border-b border-border py-3">
        <QuestionsEditor questions={(form.questions ?? []) as Question[]} onChange={(questions) => set({ questions })} errors={errors} />
      </div>
      <FieldRow label={t("limits.maxGuests")} htmlFor="maxGuests" error={errors.maxGuests} hint={t("bookingForm.guestsHint")}>
        <NumberInput id="maxGuests" min={0} max={10} value={form.maxGuests} onChange={(v) => set({ maxGuests: v })} invalid={Boolean(errors.maxGuests)} />
      </FieldRow>
    </>
  );
}

/** Confirmation: the calendar event's name and where the booker goes after booking. */
export function ConfirmationFields() {
  const { form, set, errors } = useEditorState();
  const t = useTranslations("eventTypes.policies");
  return (
    <>
      <FieldRow
        label={t("eventName")}
        htmlFor="eventNameTemplate"
        hint={t("eventNameHint", { variables: EVENT_NAME_VARIABLES.join(" "), template: DEFAULT_EVENT_NAME })}
        error={errors.eventNameTemplate}
      >
        <Input
          id="eventNameTemplate"
          maxLength={200}
          placeholder={DEFAULT_EVENT_NAME}
          value={form.eventNameTemplate ?? ""}
          onChange={(e) => set({ eventNameTemplate: e.target.value || null })}
        />
      </FieldRow>
      <FieldRow label={t("redirect")} htmlFor="redirectUrl" hint={t("redirectHint")} error={errors.redirectUrl}>
        <Input
          id="redirectUrl"
          type="url"
          value={form.redirectUrl ?? ""}
          aria-invalid={errors.redirectUrl ? true : undefined}
          onChange={(e) => set({ redirectUrl: e.target.value || null })}
        />
        {form.redirectUrl && (
          <Check
            id="redirectForwardParams"
            label={t("redirectForward")}
            hint={t("redirectForwardHint")}
            checked={Boolean(form.redirectForwardParams)}
            onChange={(v) => set({ redirectForwardParams: v })}
          />
        )}
      </FieldRow>
    </>
  );
}

/** Appearance: the time zone times are shown in, and the layouts a booker can switch between. */
export function AppearanceFields() {
  const { form, set, errors } = useEditorState();
  const t = useTranslations("eventTypes");
  const timeZones = useTimeZones();
  return (
    <>
      <FieldRow label={t("appearance.layouts")}>
        <p className="pt-1.5 text-sm text-muted-foreground">{t("appearance.layoutsBody")}</p>
      </FieldRow>
      <FieldRow label={t("policies.showTimeZone")} htmlFor="lockTimeZone" hint={t("policies.showTimeZoneHint")} error={errors.lockTimeZone}>
        <Combobox
          id="lockTimeZone"
          options={[{ value: "", label: t("policies.inviteeTimeZone") }, ...timeZoneOptions(timeZones, form.lockTimeZone)]}
          value={form.lockTimeZone ?? ""}
          onValueChange={(value) => set({ lockTimeZone: value || null })}
          searchPlaceholder={t("policies.searchTimeZones")}
          aria-invalid={errors.lockTimeZone ? true : undefined}
        />
      </FieldRow>
    </>
  );
}

/** Payments & seats: the price and refunds (PAY-002/004), and seats per time for group events (EVT-012). */
export function PaymentsFields() {
  const { form, set, errors, config } = useEditorState();
  const t = useTranslations("eventTypes.advanced");
  return (
    <>
      <PaymentSettings form={form} set={set} errors={errors} available={config.paymentsAvailable} />
      {!config.team && (
        <FieldRow label={t("seats")} htmlFor="seatsPerSlot" hint={t("seatsHint")} error={errors.seatsPerSlot}>
          <OptionalNumberInput id="seatsPerSlot" min={1} max={1000} value={form.seatsPerSlot} onChange={(v) => set({ seatsPerSlot: v })} invalid={Boolean(errors.seatsPerSlot)} />
          {form.seatsPerSlot ? (
            <Check id="seatsShowAttendees" label={t("seatsShow")} checked={Boolean(form.seatsShowAttendees)} onChange={(v) => set({ seatsShowAttendees: v })} />
          ) : null}
        </FieldRow>
      )}
    </>
  );
}

/** Recurring: whether a booker can book a weekly or monthly series, and how long it may be (EVT-013). */
export function RecurringFields() {
  const { form, set, errors } = useEditorState();
  const t = useTranslations("eventTypes.advanced");
  return (
    <FieldRow label={t("recurring")} htmlFor="recurringFrequency" error={errors.recurringFrequency}>
      <Select
        value={form.recurringFrequency ?? OFF}
        onValueChange={(value) => {
          const v = value === OFF ? null : (value as "weekly" | "monthly");
          set({ recurringFrequency: v, recurringMaxCount: v ? (form.recurringMaxCount ?? 4) : null });
        }}
      >
        <SelectTrigger id="recurringFrequency" className="w-full max-w-80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={OFF}>{t("off")}</SelectItem>
          <SelectItem value="weekly">{t("weekly")}</SelectItem>
          <SelectItem value="monthly">{t("monthly")}</SelectItem>
        </SelectContent>
      </Select>
      {form.recurringFrequency && (
        <FormField label={t("maxOccurrences")} htmlFor="recurringMaxCount" error={errors.recurringMaxCount}>
          <OptionalNumberInput id="recurringMaxCount" min={2} max={52} value={form.recurringMaxCount} onChange={(v) => set({ recurringMaxCount: v })} invalid={Boolean(errors.recurringMaxCount)} />
        </FormField>
      )}
    </FieldRow>
  );
}
