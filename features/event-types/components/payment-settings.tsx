"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { FieldRow } from "@/components/section-layout";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { CURRENCY_CODES, type Currency, currencyDigits, fromMinorUnits, toMinorUnits } from "@/lib/payments/money";
import type { EventTypeFormInput } from "../schemas";

type RefundPolicy = NonNullable<EventTypeFormInput["refundPolicy"]>;

export const DEFAULT_CURRENCY: Currency = "EUR";
const NOTICE_DEFAULT = { hours: 24, latePercent: 0 };

/** What the price field accepts for a currency: whole units, or up to its decimals after "." or ",". */
export function pricePattern(currency: string): string {
  const digits = currencyDigits(currency);
  return digits === 0 ? "\\d+" : `\\d+([.,]\\d{1,${digits}})?`;
}

/** The number fields of the "Depends on notice" rule: an empty field reads as 0, so the schema names the problem. */
const whole = (value: string) => (value === "" ? 0 : Math.trunc(Number(value)));

/**
 * The Payment section (PAY-002, PAY-004): whether bookers pay, how much, and what they get back
 * when they cancel. Without a connected payment account the switch stays off, unless a price is
 * already set, so it can still be removed.
 */
export function PaymentSettings({ form, set, errors, available }: {
  form: EventTypeFormInput;
  set: (patch: Partial<EventTypeFormInput>) => void;
  errors: Partial<Record<string, string>>;
  /** A payment account is connected (env or Settings > Payments). */
  available: boolean;
}) {
  const t = useTranslations("eventTypes.payments");
  const amount = form.priceAmount ?? null;
  const currency: string = form.priceCurrency ?? DEFAULT_CURRENCY;
  const [enabled, setEnabled] = useState(amount !== null);
  const [text, setText] = useState(amount !== null ? fromMinorUnits(amount, currency) : "");
  const policy: RefundPolicy = form.refundPolicy ?? { kind: "full" };

  const setPrice = (nextText: string, nextCurrency: string) => {
    setText(nextText);
    // Text that isn't an amount keeps the last one; the field's pattern stops Save until it is fixed.
    const minor = toMinorUnits(nextText, nextCurrency);
    set({ priceCurrency: nextCurrency as Currency, ...(minor !== null || nextText.trim() === "" ? { priceAmount: minor } : {}) });
  };

  const toggle = (on: boolean) => {
    setEnabled(on);
    if (on) set({ priceCurrency: currency as Currency, priceAmount: toMinorUnits(text, currency) });
    else set({ priceAmount: null, priceCurrency: null });
  };

  const priceDescribedBy = errors.priceAmount ? "priceAmount-error" : undefined;
  const hoursError = errors["refundPolicy.hours"];
  const percentError = errors["refundPolicy.latePercent"];
  const noticeError = hoursError ?? percentError ?? errors.refundPolicy;

  return (
    <>
      <FieldRow label={t("paidBookings")}>
        <Field orientation="horizontal">
          <Switch
            id="requirePayment"
            checked={enabled}
            disabled={!available && !enabled}
            onCheckedChange={toggle}
            aria-describedby="requirePayment-hint"
          />
          <FieldContent>
            <FieldLabel htmlFor="requirePayment" className="font-normal">
              {t("require")}
            </FieldLabel>
            <FieldDescription id="requirePayment-hint" className="text-xs">
              {available ? t("requireHint") : t("unavailable")}
            </FieldDescription>
          </FieldContent>
        </Field>
      </FieldRow>

      {enabled && (
        <>
          <FieldRow label={t("price")} htmlFor="priceAmount" error={errors.priceAmount ?? errors.priceCurrency}>
            <div className="flex gap-2">
              <Input
                id="priceAmount"
                inputMode={currencyDigits(currency) === 0 ? "numeric" : "decimal"}
                autoComplete="off"
                required
                pattern={pricePattern(currency)}
                placeholder={fromMinorUnits(0, currency)}
                className="w-40"
                value={text}
                aria-invalid={errors.priceAmount ? true : undefined}
                aria-describedby={priceDescribedBy}
                onChange={(e) => setPrice(e.target.value, currency)}
              />
              <Select value={currency} onValueChange={(next) => setPrice(text, next)}>
                <SelectTrigger
                  id="priceCurrency"
                  aria-label={t("currency")}
                  aria-invalid={errors.priceCurrency ? true : undefined}
                  className="w-28 shrink-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCY_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </FieldRow>

          <FieldRow label={t("refund")} labelId="refundPolicy-label" hint={t("refundHint")} error={noticeError}>
            <RadioGroup
              aria-labelledby="refundPolicy-label"
              value={policy.kind}
              onValueChange={(kind) =>
                set({
                  refundPolicy:
                    kind === "notice"
                      ? { kind: "notice", ...NOTICE_DEFAULT, ...(policy.kind === "notice" ? policy : {}) }
                      : { kind: kind as "full" | "none" },
                })
              }
              className="gap-2.5"
            >
              {(["full", "none", "notice"] as const).map((kind) => (
                <Field key={kind} orientation="horizontal">
                  <RadioGroupItem id={`refund-${kind}`} value={kind} />
                  <FieldLabel htmlFor={`refund-${kind}`} className="font-normal">
                    {t(`refundKinds.${kind}`)}
                  </FieldLabel>
                </Field>
              ))}
            </RadioGroup>
            {policy.kind === "notice" && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pl-6 text-sm">
                {t.rich("noticeRule", {
                  hours: () => (
                    <Input
                      key="hours"
                      id="refundHours"
                      type="number"
                      min={1}
                      max={720}
                      required
                      aria-label={t("noticeHours")}
                      aria-invalid={hoursError ? true : undefined}
                      className="w-20"
                      value={policy.hours}
                      onChange={(e) => set({ refundPolicy: { ...policy, hours: whole(e.target.value) } })}
                    />
                  ),
                  percent: () => (
                    <Input
                      key="percent"
                      id="refundLatePercent"
                      type="number"
                      min={0}
                      max={99}
                      required
                      aria-label={t("noticePercent")}
                      aria-invalid={percentError ? true : undefined}
                      className="w-20"
                      value={policy.latePercent}
                      onChange={(e) => set({ refundPolicy: { ...policy, latePercent: whole(e.target.value) } })}
                    />
                  ),
                })}
              </p>
            )}
          </FieldRow>
        </>
      )}
    </>
  );
}
