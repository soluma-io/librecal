"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { type FormatPrefs, formatDateTimeRange, formatTime, prefers12Hour } from "@/lib/format";
import { useServerText } from "@/lib/i18n/server-text-client";
import { matchLocale } from "@/lib/i18n/resolve";
import { cancelBookingAction } from "../server/public-actions";

/** The viewer's own locale, zone and clock; the browser's tag (en-GB, de-AT) when it speaks the page's language, ?lang= wins otherwise. */
function viewerPrefs(pageLocale: string): FormatPrefs {
  const browser = navigator.language || "en-US";
  const locale = matchLocale(browser) === pageLocale ? browser : pageLocale;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return { locale, timeZone, hour12: prefers12Hour(locale) };
}

/** Booking time shown in the viewer's own zone and clock (BKG-007). */
export function LocalTime({ start, end }: { start: number; end: number }) {
  const [label, setLabel] = useState<string | null>(null);
  const pageLocale = useLocale();
  useEffect(() => {
    const prefs = viewerPrefs(pageLocale);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only formatting
    setLabel(`${formatDateTimeRange(start, end, prefs)} (${prefs.timeZone.replaceAll("_", " ")})`);
  }, [start, end, pageLocale]);
  return <span suppressHydrationWarning>{label ?? new Date(start).toISOString().replace("T", " ").slice(0, 16) + " UTC"}</span>;
}

/** PAY-003: until when an unpaid booking's time is held, in the viewer's own clock. */
export function HoldNote({ until }: { until: number }) {
  const t = useTranslations("manage.notes");
  const pageLocale = useLocale();
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only formatting
    setTime(formatTime(until, viewerPrefs(pageLocale)));
  }, [until, pageLocale]);
  return (
    <p className="text-muted-foreground" suppressHydrationWarning>
      {t("awaitingPayment", { time: time ?? `${new Date(until).toISOString().slice(11, 16)} UTC` })}
    </p>
  );
}

const CONFIRM_POLL_MS = 2_000;
const CONFIRM_POLL_FOR_MS = 60_000;

/**
 * PAY-005: back from the checkout, the payment's confirmation (the provider's webhook) may still be
 * on its way. Refreshes the page every 2 s for up to a minute; the server stops rendering this once
 * the booking is confirmed. After that minute the normal waiting view (`children`) shows.
 */
export function PaymentConfirming({ children }: { children: ReactNode }) {
  const t = useTranslations("manage.heading");
  const router = useRouter();
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started >= CONFIRM_POLL_FOR_MS) {
        window.clearInterval(timer);
        setWaiting(false);
        return;
      }
      router.refresh();
    }, CONFIRM_POLL_MS);
    return () => window.clearInterval(timer);
  }, [router]);
  if (!waiting) return <>{children}</>;
  return (
    <div role="status" className="flex items-center gap-2">
      <Spinner />
      <h1 data-type-exception className="text-xl font-semibold">
        {t("confirmingPayment")}
      </h1>
    </div>
  );
}

export function CancelBookingForm({
  uid,
  token,
  label,
  series = false,
  refundNote,
  reasonRequired = false,
}: {
  uid: string;
  token: string;
  label: string;
  series?: boolean;
  /** Paid bookings (PAY-004): what the booker gets back for cancelling now. */
  refundNote?: string;
  /** The event type asks the booker for a reason to cancel; the server refuses an empty one. */
  reasonRequired?: boolean;
}) {
  const t = useTranslations("manage.cancelForm");
  const say = useServerText();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"booking" | "series">("booking");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "") || undefined;
    const result = await cancelBookingAction({ uid, token, reason, scope });
    setPending(false);
    if (!result.ok) {
      // A missing reason shows under its field; anything else above the buttons.
      const fieldError = result.fieldErrors?.reason;
      setReasonError(fieldError ? say(fieldError) : null);
      setError(fieldError ? null : say(result.message));
      return;
    }
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-3">
      {series && (
        <FieldSet className="gap-1.5">
          <FieldLegend variant="label" className="mb-1">
            {t("scope")}
          </FieldLegend>
          <RadioGroup name="scope" value={scope} onValueChange={(v) => setScope(v === "series" ? "series" : "booking")}>
            <Field orientation="horizontal">
              <RadioGroupItem id="scope-booking" value="booking" />
              <FieldLabel htmlFor="scope-booking" className="font-normal">
                {t("onlyThis")}
              </FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <RadioGroupItem id="scope-series" value="series" />
              <FieldLabel htmlFor="scope-series" className="font-normal">
                {t("allRemaining")}
              </FieldLabel>
            </Field>
          </RadioGroup>
        </FieldSet>
      )}
      {refundNote && <p className="text-sm text-muted-foreground">{refundNote}</p>}
      <FormField tone="public" label={reasonRequired ? t("reasonRequired") : t("reason")} htmlFor="reason" error={reasonError ?? undefined}>
        <Input
          id="reason"
          name="reason"
          maxLength={500}
          required={reasonRequired}
          aria-invalid={reasonError ? true : undefined}
          aria-describedby={reasonError ? "reason-error" : undefined}
        />
      </FormField>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending && <Spinner />}
          {pending ? t("cancelling") : t("confirm")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t("keep")}
        </Button>
      </div>
    </form>
  );
}
