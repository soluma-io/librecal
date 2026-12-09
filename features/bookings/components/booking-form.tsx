"use client";

import { ChevronLeft, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { Question } from "@/features/event-types/schemas";
import { emitEmbed, isEmbedded } from "@/lib/embed/bridge";
import { type FormatPrefs, formatDateLong, formatTime } from "@/lib/format";
import { withLangParam } from "@/lib/i18n/links";
import { formatMoney } from "@/lib/payments/money";
import { useServerText } from "@/lib/i18n/server-text-client";
import { joinName, nameParts } from "../booker-name";
import type { Answer, Answers } from "../responses";
import { createBookingAction, sendBookerCodeAction } from "../server/public-actions";
import { solveCaptcha } from "./captcha";
import { QuestionField } from "./question-field";

export type BookingFormConfig = {
  /** Personal host, or "a+b" for a dynamic group (TEAM-009); empty for a team. */
  username: string;
  /** Team slug for team event types (TEAM-001). */
  team?: string;
  slug: string;
  /** Routing-form response id to store on the booking (RTE-004). */
  routing?: string;
  locations: { kind: string; label: string }[];
  maxGuests: number;
  questions: Question[];
  recurring: { frequency: "weekly" | "monthly"; maxCount: number } | null;
  requiresConfirmation: boolean;
  /** Ask for first and last name instead of one name field (EVT-009). */
  splitName: boolean;
  /** The booker confirms their email with an emailed code before booking (EVT-022); a reschedule skips it. */
  emailVerification: boolean;
  /** Paid event types (PAY-002), minor units; the slot is held this long while the booker pays. Absent on a reschedule. */
  price?: { amount: number; currency: string; holdMinutes: number };
  reschedule?: { uid: string; token: string; name: string; firstName?: string; lastName?: string; email: string; previousStart: number };
  prefill: { name?: string; firstName?: string; lastName?: string; email?: string; notes?: string; answers: Answers };
  utm: Record<string, string> | null;
  link?: string;
  embed: boolean;
  /** `?lang=` of the page URL, kept on the confirmation link. */
  lang?: string;
  /** The instance requires an ALTCHA proof-of-work (ADM-007). */
  captcha: boolean;
};

type Props = {
  config: BookingFormConfig;
  slot: { start: number; end: number };
  duration: number;
  prefs: FormatPrefs;
  /** Read at submit time (they live in the widget's refs). */
  tokens: () => { hold: string; idempotencyKey: string };
  onBack: () => void;
  onTaken: () => void;
  /** The event type editor's preview: the form is shown, never sent. */
  preview?: boolean;
};

/** Booking fields are 36 px tall with 8 px corners. */
const FIELD = "h-9 rounded-lg";

/** The address as the server keys a booker code (trimmed, lower case). */
const normalEmail = (email: string) => email.trim().toLowerCase();

/** The booker's details form: identity, guests, location, questions, series length (BKG-004). */
export function BookingForm({ config, slot, duration, prefs, tokens, onBack, onTaken, preview }: Props) {
  const router = useRouter();
  const t = useTranslations("booking");
  const serverText = useServerText();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; fields?: Record<string, string> } | null>(null);
  const [locationIndex, setLocationIndex] = useState(0);
  const [answers, setAnswers] = useState<Answers>(config.prefill.answers);
  // A single booking unless the booker explicitly asks for a series.
  const [count, setCount] = useState(1);
  // Optional fields stay folded (a shorter form, less scrolling) unless they already hold something.
  const [showGuests, setShowGuests] = useState(false);
  const [showNotes, setShowNotes] = useState(Boolean(config.prefill.notes));
  // EVT-022: the address a code was sent to; the code field shows while the email field still holds it.
  // A reschedule carries the booking's manage token, which the server accepts in place of a code
  // for the booking's own address only: a changed email needs its code like a new booking.
  const [typedEmail, setTypedEmail] = useState(config.reschedule?.email ?? config.prefill.email ?? "");
  const verify =
    config.emailVerification && (!config.reschedule || normalEmail(typedEmail) !== normalEmail(config.reschedule.email));
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const initialName = nameParts(config.reschedule ?? config.prefill);
  const chosenKind = config.locations[locationIndex]?.kind;
  const visible = config.questions.filter((q) => !q.hidden);

  /** Emails the booker a code; a refusal shows like a booking error. */
  const sendCode = async (email: string): Promise<boolean> => {
    const result = await sendBookerCodeAction({
      username: config.username,
      ...(config.team && { team: config.team }),
      slug: config.slug,
      email,
    });
    if (!result.ok) {
      const emailError = result.fieldErrors?.email;
      setError({ message: result.message, ...(emailError && { fields: { "booker.email": emailError } }) });
      return false;
    }
    setCodeSentTo(normalEmail(email));
    return true;
  };

  const resendCode = async () => {
    if (preview || !codeSentTo) return;
    setResending(true);
    setError(null);
    setResent(await sendCode(codeSentTo));
    setResending(false);
  };
  const setAnswer = (key: string, value: Answer | undefined) =>
    setAnswers((a) => {
      const { [key]: _removed, ...rest } = a;
      return value === undefined ? rest : { ...rest, [key]: value };
    });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (preview) return;
    const data = new FormData(event.currentTarget);
    const guests = String(data.get("guests") ?? "")
      .split(/[,\s]+/)
      .filter(Boolean);
    const email = String(data.get("email") ?? "");
    setSubmitting(true);
    setError(null);
    // First press: send the code and show its field; the next press books with it.
    if (verify && codeSentTo !== normalEmail(email)) {
      setResent(false);
      await sendCode(email);
      setSubmitting(false);
      return;
    }
    const parts = config.splitName
      ? { firstName: String(data.get("firstName") ?? "").trim(), lastName: String(data.get("lastName") ?? "").trim() }
      : null;
    const captcha = config.captcha ? await solveCaptcha().catch(() => undefined) : undefined;
    const result = await createBookingAction({
      username: config.username,
      ...(config.team && { team: config.team }),
      ...(config.routing && { routing: config.routing }),
      slug: config.slug,
      start: slot.start,
      duration,
      booker: {
        ...(parts ? { name: joinName(parts), ...parts } : { name: String(data.get("name") ?? "") }),
        email,
        timeZone: prefs.timeZone,
        locale: prefs.locale,
      },
      guests,
      notes: String(data.get("notes") ?? "") || undefined,
      idempotencyKey: tokens().idempotencyKey,
      holdToken: tokens().hold,
      locationIndex: config.locations.length ? locationIndex : undefined,
      phone: chosenKind === "phone_attendee" ? String(data.get("phone") ?? "") : undefined,
      reschedule: config.reschedule && { uid: config.reschedule.uid, token: config.reschedule.token },
      responses: answers,
      utm: config.utm,
      embed: config.embed || undefined,
      link: config.link,
      recurringCount: config.recurring && count > 1 ? count : undefined,
      captcha,
      emailCode: verify ? String(data.get("emailCode") ?? "").replace(/\s/g, "") : undefined,
    });
    if (result.ok) {
      emitEmbed("bookingSuccessful", {
        uid: result.data.uid,
        status: result.data.status,
        start: slot.start,
        end: slot.end,
        ...(result.data.external && { redirect: result.data.redirect }),
      });
      if (result.data.external) {
        // External thank-you page (EVT-016): leave the embed frame if we are in one.
        if (isEmbedded()) {
          try {
            window.top!.location.href = result.data.redirect;
            return;
          } catch {
            // Cross-origin top navigation can be blocked; fall back to this frame.
          }
        }
        window.location.assign(result.data.redirect);
        return;
      }
      router.push(withLangParam(result.data.redirect, config.lang));
      return;
    }
    setSubmitting(false);
    setError({ message: result.message, fields: result.fieldErrors });
    emitEmbed("bookingFailed", { message: result.message });
    if (/taken/.test(result.message)) onTaken();
  };

  const verb = config.reschedule
    ? t("form.confirmNew")
    : config.price
      ? t("form.continueToPayment")
      : config.requiresConfirmation
        ? t("form.request")
        : t("form.confirm");

  const halves = "col-span-2 @lg/panel:col-span-1";
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <h2 className="text-sm font-semibold">
          {t("form.when", {
            date: formatDateLong(slot.start, prefs),
            start: formatTime(slot.start, prefs),
            end: formatTime(slot.end, prefs),
          })}
        </h2>
        <p className="text-sm text-muted-foreground">{prefs.timeZone.replaceAll("_", " ")}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {config.splitName ? (
          <>
            <FormField tone="public" className={halves} label={t("form.firstName")} htmlFor="firstName" error={serverText(error?.fields?.["booker.firstName"])}>
              <Input
                className={FIELD}
                id="firstName"
                name="firstName"
                autoComplete="given-name"
                required
                maxLength={60}
                defaultValue={initialName.firstName}
              />
            </FormField>
            <FormField tone="public"
              className={halves}
              label={t("form.lastName")}
              htmlFor="lastName"
              error={serverText(error?.fields?.["booker.lastName"] ?? error?.fields?.["booker.name"])}
            >
              <Input
                className={FIELD}
                id="lastName"
                name="lastName"
                autoComplete="family-name"
                required
                maxLength={60}
                defaultValue={initialName.lastName}
              />
            </FormField>
          </>
        ) : (
          <FormField tone="public" className={halves} label={t("form.name")} htmlFor="name" error={serverText(error?.fields?.["booker.name"])}>
            <Input
              className={FIELD}
              id="name"
              name="name"
              autoComplete="name"
              required
              maxLength={100}
              defaultValue={config.reschedule?.name ?? config.prefill.name}
            />
          </FormField>
        )}
        <FormField tone="public"
          className={config.splitName ? "col-span-2" : halves}
          label={t("form.email")}
          htmlFor="email"
          error={serverText(error?.fields?.["booker.email"])}
        >
          <Input
            className={FIELD}
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={config.reschedule?.email ?? config.prefill.email}
            onChange={(e) => {
              setTypedEmail(e.target.value);
              // A different address needs its own code: back to the first step.
              if (codeSentTo && normalEmail(e.target.value) !== codeSentTo) setCodeSentTo(null);
            }}
          />
        </FormField>
        {verify && codeSentTo && (
          <FormField tone="public"
            className="col-span-2"
            label={t("form.code")}
            htmlFor="emailCode"
            hint={resent ? t("form.codeResent") : t("form.codeSent", { email: codeSentTo })}
            error={serverText(error?.fields?.emailCode)}
          >
            <div className="flex flex-wrap gap-2">
              <Input
                className={`${FIELD} w-36 tracking-widest`}
                id="emailCode"
                name="emailCode"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                aria-invalid={error?.fields?.emailCode ? true : undefined}
                aria-describedby={error?.fields?.emailCode ? "emailCode-error" : undefined}
              />
              <Button type="button" variant="outline" className="h-9 rounded-lg" disabled={resending || submitting} onClick={resendCode}>
                {resending && <Spinner />}
                {t("form.resendCode")}
              </Button>
            </div>
          </FormField>
        )}
        {config.maxGuests > 0 && !config.reschedule && (showGuests || error?.fields?.guests) && (
          <FormField tone="public"
            className="col-span-2"
            label={t("form.guests")}
            htmlFor="guests"
            hint={t("form.guestsHint", { count: config.maxGuests })}
            error={serverText(error?.fields?.guests)}
          >
            <Input className={FIELD} id="guests" name="guests" autoFocus={showGuests} />
          </FormField>
        )}
        {config.locations.length > 1 && (
          <FieldSet className="col-span-2 gap-1.5">
            <FieldLegend variant="label" className="mb-1">
              {t("form.location")}
            </FieldLegend>
            <RadioGroup
              name="location"
              value={String(locationIndex)}
              onValueChange={(v) => setLocationIndex(Number(v))}
            >
              {config.locations.map((loc, i) => (
                <Field key={loc.kind} orientation="horizontal">
                  <RadioGroupItem id={`location-${i}`} value={String(i)} />
                  <FieldLabel htmlFor={`location-${i}`} className="font-normal">
                    {loc.label}
                  </FieldLabel>
                </Field>
              ))}
            </RadioGroup>
          </FieldSet>
        )}
        {chosenKind === "phone_attendee" && (
          <FormField tone="public"
            className="col-span-2"
            label={t("form.phone")}
            htmlFor="phone"
            hint={t("form.phoneHint")}
            error={serverText(error?.fields?.phone)}
          >
            <Input className={FIELD} id="phone" name="phone" type="tel" autoComplete="tel" required />
          </FormField>
        )}
        {visible.map((q) => (
          <div key={q.key} className="col-span-2">
            <QuestionField
              question={q}
              value={answers[q.key]}
              error={serverText(error?.fields?.[`answers.${q.key}`])}
              onChange={(v) => setAnswer(q.key, v)}
            />
          </div>
        ))}
        {config.recurring && !config.reschedule && (
          <FormField tone="public"
            className="col-span-2"
            label={t("form.occurrences")}
            htmlFor="occurrences"
            hint={t(config.recurring.frequency === "weekly" ? "form.repeatsWeekly" : "form.repeatsMonthly")}
          >
            <Select value={String(count)} onValueChange={(v) => setCount(Number(v))}>
              <SelectTrigger id="occurrences" className="h-9 w-full rounded-lg">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: config.recurring.maxCount }, (_, i) => i + 1).map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n === 1 ? t("form.once") : t("form.times", { count: n })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        )}
        {showNotes && (
          <FormField tone="public" className="col-span-2" label={t("form.notes")} htmlFor="notes">
            <Textarea
              id="notes"
              name="notes"
              maxLength={2000}
              defaultValue={config.prefill.notes}
              autoFocus={!config.prefill.notes}
              className="min-h-20 rounded-lg"
            />
          </FormField>
        )}
      </div>
      {((config.maxGuests > 0 && !config.reschedule && !showGuests && !error?.fields?.guests) || !showNotes) && (
        <div className="-ml-2.5 flex flex-wrap gap-1">
          {config.maxGuests > 0 && !config.reschedule && !showGuests && !error?.fields?.guests && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowGuests(true)}>
              <Plus className="size-4" aria-hidden /> {t("form.addGuests")}
            </Button>
          )}
          {!showNotes && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowNotes(true)}>
              <Plus className="size-4" aria-hidden /> {t("form.addNote")}
            </Button>
          )}
        </div>
      )}
      {config.requiresConfirmation && !config.reschedule && (
        <p className="text-sm text-muted-foreground">{t("form.confirmsNote")}</p>
      )}
      {verify && !codeSentTo && <p className="text-sm text-muted-foreground">{t("form.verifyNote")}</p>}
      {config.price && !config.reschedule && (
        <p className="text-sm text-muted-foreground">
          {t("form.paymentNote", { amount: formatMoney(config.price.amount, config.price.currency, prefs.locale), minutes: config.price.holdMinutes })}
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{serverText(error.message)}</AlertDescription>
        </Alert>
      )}
      {/* On phones the buttons stay at the bottom of the screen while the form scrolls. */}
      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-border bg-card px-4 py-3 @lg/booker:-mx-6 @lg/booker:px-6 @xl/panel:static @xl/panel:mx-0 @xl/panel:border-0 @xl/panel:bg-transparent @xl/panel:p-0">
        <Button type="button" size="lg" variant="outline" onClick={onBack}>
          <ChevronLeft className="size-4" aria-hidden /> {t("form.back")}
        </Button>
        <Button type="submit" size="lg" disabled={submitting} className="flex-1 @xl/panel:flex-none">
          {submitting && <Spinner />}
          {submitting ? t("form.sending") : verb}
        </Button>
      </div>
    </form>
  );
}
