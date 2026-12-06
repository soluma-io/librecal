"use client";

import { useTranslations } from "next-intl";
import { FormField } from "@/components/form-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EVENT_NAME_VARIABLES, type EventTypeFormInput } from "../schemas";
import { FieldRow } from "@/components/section-layout";

type Props = {
  form: EventTypeFormInput;
  set: (patch: Partial<EventTypeFormInput>) => void;
  errors: Partial<Record<string, string>>;
  timeZones: readonly string[];
};

type Limits = NonNullable<EventTypeFormInput["bookingLimits"]>;
const PERIODS = [
  ["day", "perDay"],
  ["week", "perWeek"],
  ["month", "perMonth"],
  ["year", "perYear"],
] as const;

const numOrNull = (value: string) => (value === "" ? null : Number(value));

/** The default name of a calendar event (a title is data, so it stays English). */
const DEFAULT_EVENT_NAME = "{event} between {host} and {attendee}";

/** Radix SelectItem values must be non-empty; stands in for "Off". */
const OFF = "__off";

function Check({
  id,
  label,
  checked,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className="font-normal">
          {label}
        </FieldLabel>
        {hint && (
          <FieldDescription id={`${id}-hint`} className="text-xs">
            {hint}
          </FieldDescription>
        )}
      </FieldContent>
    </Field>
  );
}

function LimitsFields({
  idPrefix,
  legend,
  unit,
  value,
  onChange,
}: {
  idPrefix: string;
  legend: string;
  unit: string;
  value: Limits;
  onChange: (v: Limits) => void;
}) {
  const t = useTranslations("eventTypes.limits");
  return (
    <FieldRow label={legend}>
      <div role="group" aria-label={legend} className="grid gap-3 sm:grid-cols-4">
        {PERIODS.map(([period, key]) => (
          <FormField key={period} label={t(key, { unit })} htmlFor={`${idPrefix}-${period}`}>
            <Input
              id={`${idPrefix}-${period}`}
              type="number"
              min={1}
              value={value[period] ?? ""}
              onChange={(e) => {
                const { [period]: _drop, ...rest } = value;
                onChange(e.target.value === "" ? rest : { ...rest, [period]: Number(e.target.value) });
              }}
            />
          </FormField>
        ))}
      </div>
    </FieldRow>
  );
}

/** The Limits section's second half: how many bookings and how much booked time per period (EVT-010). */
export function BookingLimits({ form, set }: Pick<Props, "form" | "set">) {
  const t = useTranslations("eventTypes.limits");
  return (
    <>
      <LimitsFields
        idPrefix="limit-bookings"
        legend={t("frequency")}
        unit={t("unitBookings")}
        value={form.bookingLimits ?? {}}
        onChange={(v) => set({ bookingLimits: v })}
      />
      <LimitsFields
        idPrefix="limit-minutes"
        legend={t("totalTime")}
        unit={t("unitMinutesTitle")}
        value={form.durationLimits ?? {}}
        onChange={(v) => set({ durationLimits: v })}
      />
    </>
  );
}

/** The Advanced section: confirmation (EVT-011), seats (EVT-012), recurring (EVT-013), single-use links only (EVT-015). */
export function AdvancedSettings({ form, set, errors, team }: Pick<Props, "form" | "set" | "errors"> & { team?: boolean }) {
  const t = useTranslations("eventTypes.advanced");
  return (
    <>
      <FieldRow label={t("confirmation")}>
        <Check
          id="requiresConfirmation"
          label={t("requires")}
          hint={t("requiresHint")}
          checked={Boolean(form.requiresConfirmation)}
          onChange={(v) => set({ requiresConfirmation: v })}
        />
        {form.requiresConfirmation && (
          <FormField
            label={t("threshold")}
            htmlFor="confirmationThreshold"
            hint={t("thresholdHint")}
            error={errors.confirmationThresholdMinutes}
          >
            <Input
              id="confirmationThreshold"
              type="number"
              min={1}
              className="w-40"
              value={form.confirmationThresholdMinutes ? form.confirmationThresholdMinutes / 60 : ""}
              onChange={(e) =>
                set({
                  confirmationThresholdMinutes: e.target.value === "" ? null : Math.round(Number(e.target.value) * 60),
                })
              }
            />
          </FormField>
        )}
      </FieldRow>

      {!team && (
        <>
          <FieldRow
            label={t("seats")}
            htmlFor="seatsPerSlot"
            hint={t("seatsHint")}
            error={errors.seatsPerSlot}
          >
            <Input
              id="seatsPerSlot"
              type="number"
              min={1}
              max={1000}
              className="w-40"
              value={form.seatsPerSlot ?? ""}
              onChange={(e) => set({ seatsPerSlot: numOrNull(e.target.value) })}
            />
            {form.seatsPerSlot ? (
              <Check
                id="seatsShowAttendees"
                label={t("seatsShow")}
                checked={Boolean(form.seatsShowAttendees)}
                onChange={(v) => set({ seatsShowAttendees: v })}
              />
            ) : null}
          </FieldRow>

          <FieldRow label={t("recurring")} htmlFor="recurringFrequency" error={errors.recurringFrequency}>
            <Select
              value={form.recurringFrequency ?? OFF}
              onValueChange={(value) => {
                const v = value === OFF ? null : (value as "weekly" | "monthly");
                set({ recurringFrequency: v, recurringMaxCount: v ? (form.recurringMaxCount ?? 4) : null });
              }}
            >
              <SelectTrigger id="recurringFrequency" className="w-full max-w-72">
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
                <Input
                  id="recurringMaxCount"
                  type="number"
                  min={2}
                  max={52}
                  className="w-40"
                  value={form.recurringMaxCount ?? ""}
                  onChange={(e) => set({ recurringMaxCount: numOrNull(e.target.value) })}
                />
              </FormField>
            )}
          </FieldRow>

          <FieldRow label={t("bookingLinks")}>
            <Check
              id="linkOnly"
              label={t("linkOnly")}
              hint={t("linkOnlyHint")}
              checked={Boolean(form.linkOnly)}
              onChange={(v) => set({ linkOnly: v })}
            />
          </FieldRow>
        </>
      )}
    </>
  );
}

/** The Policies section: cancelling and rescheduling, the time zone shown, the calendar event's name, the redirect (EVT-016/017). */
export function PolicySettings({ form, set, errors, timeZones }: Props) {
  const t = useTranslations("eventTypes.policies");
  return (
    <>
      <FieldRow label={t("cancelling")}>
        <Check
          id="disableCancelling"
          label={t("noCancel")}
          checked={Boolean(form.disableCancelling)}
          onChange={(v) => set({ disableCancelling: v })}
        />
        <Check
          id="disableRescheduling"
          label={t("noReschedule")}
          checked={Boolean(form.disableRescheduling)}
          onChange={(v) => set({ disableRescheduling: v })}
        />
      </FieldRow>
      <FieldRow label={t("cutoff")} htmlFor="cancelCutoff" error={errors.cancelCutoffMinutes}>
        <Input
          id="cancelCutoff"
          type="number"
          min={1}
          className="w-40"
          value={form.cancelCutoffMinutes ? form.cancelCutoffMinutes / 60 : ""}
          onChange={(e) =>
            set({ cancelCutoffMinutes: e.target.value === "" ? null : Math.round(Number(e.target.value) * 60) })
          }
        />
      </FieldRow>
      <FieldRow
        label={t("showTimeZone")}
        htmlFor="lockTimeZone"
        hint={t("showTimeZoneHint")}
        error={errors.lockTimeZone}
      >
        <Combobox
          id="lockTimeZone"
          options={[{ value: "", label: t("inviteeTimeZone") }, ...timeZoneOptions(timeZones, form.lockTimeZone)]}
          value={form.lockTimeZone ?? ""}
          onValueChange={(value) => set({ lockTimeZone: value || null })}
          searchPlaceholder={t("searchTimeZones")}
          aria-invalid={errors.lockTimeZone ? true : undefined}
        />
      </FieldRow>
      <FieldRow
        label={t("eventName")}
        htmlFor="eventNameTemplate"
        hint={t("eventNameHint", { variables: EVENT_NAME_VARIABLES.join(" "), template: DEFAULT_EVENT_NAME })}
        error={errors.eventNameTemplate}
      >
        <Input
          id="eventNameTemplate"
          maxLength={200}
          value={form.eventNameTemplate ?? ""}
          onChange={(e) => set({ eventNameTemplate: e.target.value || null })}
        />
      </FieldRow>
      <FieldRow
        label={t("redirect")}
        htmlFor="redirectUrl"
        hint={t("redirectHint")}
        error={errors.redirectUrl}
      >
        <Input
          id="redirectUrl"
          type="url"
          value={form.redirectUrl ?? ""}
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
