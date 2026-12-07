"use client";

import { useTranslations } from "next-intl";
import { CONFIG_FIELD_CLASS, ConfigField, ConfigForm } from "@/components/config-fields";
import { ConfigSection } from "@/components/config-page";
import { Input } from "@/components/ui/input";
import { type ActionState, idle } from "@/lib/actions";
import { fromActionState, type SaveOutcome } from "@/lib/autosave";
import { useServerText } from "@/lib/i18n/server-text-client";
import { type Autosave, useAutosave } from "@/lib/use-autosave";

/**
 * Settings > Limits (TEAM-017): how many bookings and how many booked minutes each host may take
 * per day, week, month and year, across all of the team's event types. The same period rows as
 * an event type's limits; each field saves as it changes, and an empty field means no limit.
 */

export const PERIODS = ["day", "week", "month", "year"] as const;
type Period = (typeof PERIODS)[number];
export type PeriodLimits = Partial<Record<Period, number>>;
export type TeamLimitsValue = { bookingLimits: PeriodLimits; durationLimits: PeriodLimits };

const KINDS = ["bookingLimits", "durationLimits"] as const;
type Kind = (typeof KINDS)[number];
/** One field per kind and period, named as the server names its errors ("bookingLimits.day"). */
export type LimitField = `${Kind}.${Period}`;
export type LimitValues = Record<LimitField, string>;

/** The largest value the server takes for each period. */
export const LIMIT_MAX: Record<Period, number> = { day: 10_000, week: 10_000, month: 100_000, year: 1_000_000 };

const fieldsOf = (kind: Kind) => PERIODS.map((period) => `${kind}.${period}` as const);

/** The saved limits as the fields' text. */
export function limitsToValues(limits: TeamLimitsValue): LimitValues {
  const out = {} as LimitValues;
  for (const kind of KINDS) for (const period of PERIODS) out[`${kind}.${period}`] = limits[kind][period]?.toString() ?? "";
  return out;
}

/** The fields' text as limits; the first field that is not empty and not a whole number in range is named. */
export function valuesToLimits(values: LimitValues): { ok: true; limits: TeamLimitsValue } | { ok: false; field: LimitField; max: number } {
  const limits: TeamLimitsValue = { bookingLimits: {}, durationLimits: {} };
  for (const kind of KINDS) {
    for (const period of PERIODS) {
      const field = `${kind}.${period}` as const;
      const text = values[field].trim();
      if (text === "") continue;
      const value = Number(text);
      if (!/^\d+$/.test(text) || value < 1 || value > LIMIT_MAX[period]) return { ok: false, field, max: LIMIT_MAX[period] };
      limits[kind][period] = value;
    }
  }
  return { ok: true, limits };
}

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

function LimitInput({ form, field, label }: { form: Autosave<LimitValues>; field: LimitField; label: string }) {
  const error = form.errors[field];
  return (
    <ConfigField name={field} label={label} error={error}>
      <Input
        id={field}
        name={field}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={form.values[field]}
        onChange={(e) => form.set(field, e.target.value, { debounce: true })}
        onBlur={() => form.flush(field)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${field}-error` : undefined}
        className={CONFIG_FIELD_CLASS}
      />
    </ConfigField>
  );
}

export function TeamLimits({ initial, save }: { initial: TeamLimitsValue; save: Action }) {
  const t = useTranslations("teams.limits");
  const serverText = useServerText();
  const form = useAutosave<LimitValues>(limitsToValues(initial), async (values): Promise<SaveOutcome> => {
    const parsed = valuesToLimits(values);
    if (!parsed.ok) return { ok: false, fieldErrors: { [parsed.field]: t("wholeNumber", { max: parsed.max }) } };
    const data = new FormData();
    data.set("payload", JSON.stringify(parsed.limits));
    const outcome = fromActionState(await save(idle, data));
    if (outcome.ok) return outcome;
    const fieldErrors = outcome.fieldErrors && Object.fromEntries(Object.entries(outcome.fieldErrors).map(([key, text]) => [key, serverText(text)]));
    return { ok: false, message: serverText(outcome.message), fieldErrors };
  });
  const group = (kind: Kind, legend: string) => (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-xs font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-3 medium:grid-cols-4">
        {fieldsOf(kind).map((field) => (
          <LimitInput key={field} form={form} field={field} label={t(field.split(".")[1] as Period)} />
        ))}
      </div>
    </fieldset>
  );
  return (
    <ConfigForm form={form}>
      <ConfigSection id="team-limits-heading" title={t("title")} description={t("description")}>
        {group("bookingLimits", t("bookings"))}
        {group("durationLimits", t("minutes"))}
      </ConfigSection>
    </ConfigForm>
  );
}
