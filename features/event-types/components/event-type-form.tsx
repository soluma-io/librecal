"use client";

import { Code2, Copy, CopyPlus, ExternalLink, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useTimeZones } from "@/lib/use-time-zones";
import { FormField } from "@/components/form-field";
import { TopBarMenu } from "@/components/overflow-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { type ActionState, idle } from "@/lib/actions";
import { minutesText } from "@/features/dashboard/overview";
import { cn } from "@/lib/cn";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import {
  type EventTypeFormInput,
  LOCATION_KINDS,
  locationKindLabel,
  LOCATION_NEEDS_VALUE,
  type LocationKind,
  type Question,
  slugify,
} from "../schemas";
import { AdvancedSettings, BookingLimits, PolicySettings } from "./advanced-settings";
import { FieldRow, InvalidMark, SECTION_LINK_CLASS, SECTION_NAV_CLASS } from "@/components/section-layout";
import type { SectionKey } from "./editor-sections";
import { PaymentSettings } from "./payment-settings";
import { QuestionsEditor } from "./questions-editor";

export type CalendarOption = { id: string; name: string; account: string; readOnly: boolean };
export type CalendarSettings = { conflictCalendarIds: string[]; destinationCalendarId: string | null };

/** Which connected account a location kind needs, if any (INT-008/009). */
const LOCATION_REQUIRES: Partial<
  Record<LocationKind, { provider: string; message: "locations.needGoogle" | "locations.needMicrosoft" | "locations.needZoom" }>
> = {
  google_meet: { provider: "google", message: "locations.needGoogle" },
  ms_teams: { provider: "microsoft", message: "locations.needMicrosoft" },
  zoom: { provider: "zoom", message: "locations.needZoom" },
};

const DURATION_CHOICES = [15, 20, 30, 45, 60, 90, 120];
const NOTICE_UNITS = { minutes: 1, hours: 60, days: 1440 } as const;

type NoticeUnit = keyof typeof NOTICE_UNITS;

function splitNotice(minutes: number): { value: number; unit: NoticeUnit } {
  if (minutes && minutes % 1440 === 0) return { value: minutes / 1440, unit: "days" };
  if (minutes && minutes % 60 === 0) return { value: minutes / 60, unit: "hours" };
  return { value: minutes, unit: "minutes" };
}

const num = (value: string) => (value === "" ? 0 : Number(value));

/** Radix SelectItem values must be non-empty; this stands in for "use the default". */
const NONE = "__none";
const fromSelect = (value: string) => (value === NONE ? null : value);

/** The form's id: the top bar's Save button submits it from outside. */
const FORM_ID = "event-type-form";

// ------------------------------------------------------------------------ what the bars show

type EditorState = {
  dirty: boolean;
  pending: boolean;
  counts: Partial<Record<SectionKey, number>>;
  /** Sections holding a field with an error, in page order. */
  invalid: SectionKey[];
};
const INITIAL_STATE: EditorState = { dirty: false, pending: false, counts: {}, invalid: [] };

const sameState = (a: EditorState, b: EditorState) =>
  a.dirty === b.dirty &&
  a.pending === b.pending &&
  a.counts.locations === b.counts.locations &&
  a.counts.questions === b.counts.questions &&
  a.invalid.join() === b.invalid.join();

const EditorContext = createContext<{ state: EditorState; report: (patch: Partial<EditorState>) => void }>({
  state: INITIAL_STATE,
  report: () => {},
});

/** Wraps the whole page: the form reports its state here so the top bar and the section list can show it. */
export function EditorProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(INITIAL_STATE);
  const report = useCallback(
    (patch: Partial<EditorState>) =>
      setState((prev) => {
        const next = { ...prev, ...patch };
        return sameState(prev, next) ? prev : next;
      }),
    [],
  );
  const value = useMemo(() => ({ state, report }), [state, report]);
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

/** The top bar's quiet status: "Unsaved changes" once a field differs from what was last saved. */
export function UnsavedStatus() {
  const { state } = useContext(EditorContext);
  const t = useTranslations("eventTypes.editor");
  return state.dirty ? t("unsaved") : null;
}

/** The top bar's Save: submits the form from outside it. The name says "Save changes" for editing. */
export function SaveButton({ isNew }: { isNew: boolean }) {
  const { state } = useContext(EditorContext);
  const t = useTranslations("eventTypes.editor");
  return (
    <Button size="bar" type="submit" form={FORM_ID} disabled={state.pending} aria-label={isNew ? undefined : t("saveChanges")}>
      {state.pending && <Spinner />}
      {isNew ? t("create") : t("save")}
    </Button>
  );
}

/**
 * The section list: a column beside the form from 1100 px, a row of tabs in the view row below.
 * `current` is null on a page that shows every section in one scroll (a new event type); the links
 * then jump to the section instead.
 */
export function SectionNav({ sections, current, basePath, counts }: {
  sections: { key: SectionKey; label: string }[];
  current: SectionKey | null;
  basePath: string;
  /** Counts known on the server (workflows, links); locations and questions follow the form as it changes. */
  counts: Partial<Record<SectionKey, number>>;
}) {
  const { state } = useContext(EditorContext);
  const t = useTranslations("eventTypes.sections");
  const shown = { ...counts, ...state.counts };
  return (
    <nav
      aria-label={t("nav")}
      data-shell="view-row"
      className={SECTION_NAV_CLASS}
    >
      {sections.map((s) => {
        const count = shown[s.key];
        const invalid = state.invalid.includes(s.key);
        const className = SECTION_LINK_CLASS;
        const body = (
          <>
            <span className="flex items-center gap-1.5">
              {s.label}
              {invalid && <InvalidMark />}
            </span>
            {count !== undefined && count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
          </>
        );
        return current === null ? (
          <a key={s.key} href={`#${s.key}`} data-invalid={invalid || undefined} className={className}>{body}</a>
        ) : (
          <Link
            key={s.key}
            href={`${basePath}?section=${s.key}`}
            replace
            scroll={false}
            aria-current={s.key === current ? "page" : undefined}
            data-invalid={invalid || undefined}
            className={className}
          >
            {body}
          </Link>
        );
      })}
    </nav>
  );
}

/** The top bar's ⋮: preview, embed, copy link, duplicate, delete (the last two ask first). */
export function EditorMenu({ title, previewUrl, copyUrl, embedTarget, duplicate, remove }: {
  title: string;
  previewUrl: string | null;
  copyUrl: string | null;
  /** The `embed` query value that opens the Embed sheet on this page; null hides the item. */
  embedTarget: string | null;
  duplicate?: () => Promise<void>;
  /** A server action; a team's takes the previous state, a personal one's takes nothing. An error state is shown in the dialog. */
  remove: (prev: ActionState) => Promise<ActionState | void>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("eventTypes");
  const st = useServerText();
  const embedParams = new URLSearchParams(search);
  embedParams.delete("embedTab");
  // The Embed sheet replaces any sheet already open on the page, so two never stack.
  embedParams.delete("workflow");
  embedParams.delete("link");
  if (embedTarget) embedParams.set("embed", embedTarget);

  return (
    <>
      <TopBarMenu>
        {previewUrl && (
          <DropdownMenuItem asChild>
            <a href={previewUrl} target="_blank" rel="noopener">
              <ExternalLink aria-hidden />
              {t("editor.previewPage")}
            </a>
          </DropdownMenuItem>
        )}
        {embedTarget && (
          <DropdownMenuItem asChild>
            <Link href={`${pathname}?${embedParams}`} scroll={false}>
              <Code2 aria-hidden />
              {t("editor.embed")}
            </Link>
          </DropdownMenuItem>
        )}
        {copyUrl && (
          <DropdownMenuItem
            onSelect={async () => {
              try {
                await navigator.clipboard.writeText(copyUrl);
              } catch {
                // Clipboard access denied (insecure context or permissions): nothing to confirm.
              }
            }}
          >
            <Copy aria-hidden />
            {t("editor.copyLink")}
          </DropdownMenuItem>
        )}
        {duplicate && (
          <DropdownMenuItem
            disabled={pending}
            onSelect={() =>
              startTransition(async () => {
                await duplicate();
                router.push("/event-types");
              })
            }
          >
            <CopyPlus aria-hidden />
            {t("editor.duplicate")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => { setError(null); setConfirming(true); }}>
          <Trash2 aria-hidden />
          {t("editor.delete")}
        </DropdownMenuItem>
      </TopBarMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rowActions.deleteTitle", { title })}</AlertDialogTitle>
            <AlertDialogDescription>{t("rowActions.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("rowActions.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={(event) => {
                // Stay open: a refusal (upcoming bookings) shows here, a deletion leaves the page.
                event.preventDefault();
                startTransition(async () => {
                  const result = await remove(idle);
                  if (result && result.status === "error") setError(st(result.message ?? t("rowActions.deleteFailed")));
                });
              }}
            >
              {t("rowActions.deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ------------------------------------------------------------------------------ the form

/** One section of the form. Every section stays mounted, so Save sends every field; the others are `hidden`. */
function Section({ id, current, children }: { id: SectionKey; current: SectionKey | null; children: ReactNode }) {
  const t = useTranslations("eventTypes.sections");
  return (
    <section
      id={id}
      data-section={id}
      aria-labelledby={`${id}-title`}
      hidden={current !== null && current !== id}
      className="flex scroll-mt-28 flex-col"
    >
      <h2 id={`${id}-title`} className="pb-1 text-sm font-semibold">
        {t(id)}
      </h2>
      {children}
    </section>
  );
}

export function EventTypeFormView(props: {
  initial: EventTypeFormInput;
  schedules: { id: string; name: string; isDefault: boolean }[];
  profileUrl: string;
  isNew: boolean;
  calendars: CalendarOption[];
  calendarSettings: CalendarSettings;
  connectedProviders: string[];
  /** The own meeting server's name (MEETING_SERVER_NAME), or null when none is configured (INT-016). */
  meetingServerName?: string | null;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  /** Team event types: hosts use their own schedules; seats, series and private links are personal-only. */
  team?: boolean;
  /** A payment account is connected, so the Payment section can ask for a price (PAY-001). */
  paymentsAvailable?: boolean;
  /** The section shown; null shows every section in one scroll (a new event type). */
  section: SectionKey | null;
}) {
  const [form, setForm] = useState<EventTypeFormInput>(props.initial);
  const [slugTouched, setSlugTouched] = useState(!props.isNew);
  const [notice, setNotice] = useState(splitNotice(props.initial.minNoticeMinutes));
  const [state, action, pending] = useActionState(props.action, idle);
  const t = useTranslations("eventTypes");
  const st = useServerText();
  const locale = useLocale();
  const errors = Object.fromEntries(Object.entries(state.fieldErrors ?? {}).map(([field, message]) => [field, st(message)]));
  const set = (patch: Partial<EventTypeFormInput>) => setForm((f) => ({ ...f, ...patch }));
  const [calendarSettings, setCalendarSettings] = useState<CalendarSettings>(props.calendarSettings);
  const [newLocation, setNewLocation] = useState<LocationKind | "">("");
  const payload = { ...form, minNoticeMinutes: notice.value * NOTICE_UNITS[notice.unit], calendarSettings };
  const setLocation = (index: number, value: string | null) =>
    set({ locations: form.locations.map((l, i) => (i === index ? { ...l, value } : l)) });
  const usedKinds = new Set(form.locations.map((l) => l.kind));
  const timeZones = useTimeZones();
  const router = useRouter();
  const pathname = usePathname();
  const { report } = useContext(EditorContext);

  // "Unsaved changes" means the fields differ from what was last saved (or loaded).
  const snapshot = JSON.stringify(payload);
  const [baseline, setBaseline] = useState(snapshot);
  const [submitted, setSubmitted] = useState(snapshot);
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.status === "success") setBaseline(submitted);
  }
  const dirty = snapshot !== baseline;
  const locationCount = form.locations.length;
  const questionCount = (form.questions ?? []).length;
  useEffect(() => {
    report({ dirty, pending, counts: { locations: locationCount, questions: questionCount } });
  }, [report, dirty, pending, locationCount, questionCount]);

  // Errors the server returns show only in their own rows, and those may sit in hidden sections. After each
  // save, mark the sections that hold an error, and if the one shown has none, show the first that does.
  const formRef = useRef<HTMLFormElement>(null);
  const handled = useRef(state);
  useEffect(() => {
    const invalid = [...(formRef.current?.querySelectorAll<HTMLElement>("[data-section]") ?? [])]
      .filter((section) => section.querySelector("[data-invalid]"))
      .map((section) => section.dataset.section as SectionKey);
    report({ invalid });
    if (handled.current === state) return;
    handled.current = state;
    if (props.section !== null && invalid.length > 0 && !invalid.includes(props.section)) {
      router.replace(`${pathname}?section=${invalid[0]}`, { scroll: false });
    }
  }, [state, report, props.section, router, pathname]);

  const toggleExtra = (d: number) =>
    set({
      extraDurations: form.extraDurations.includes(d)
        ? form.extraDurations.filter((x) => x !== d)
        : [...form.extraDurations, d],
    });

  const dispatch = submitWithoutReset(action);
  const slugPreview = `${props.profileUrl}/${form.slug || "…"}`;

  return (
    <form
      id={FORM_ID}
      ref={formRef}
      action={action}
      onSubmit={(event) => {
        setSubmitted(snapshot);
        dispatch(event);
      }}
      // A browser can't focus an invalid field in a hidden section: show that section instead.
      onInvalidCapture={(event) => {
        const hiddenSection = (event.target as HTMLElement).closest<HTMLElement>("[data-section][hidden]");
        if (hiddenSection?.dataset.section) router.replace(`${pathname}?section=${hiddenSection.dataset.section}`, { scroll: false });
      }}
      className={cn("flex flex-col gap-6", props.section !== null && "gap-0")}
    >
      <input type="hidden" name="payload" value={JSON.stringify(payload)} />
      {state.message && (
        <Alert variant={state.status === "success" ? "success" : "destructive"} className="mb-4">
          <AlertDescription>{st(state.message)}</AlertDescription>
        </Alert>
      )}

      <Section id="basics" current={props.section}>
        <FieldRow label={t("basics.title")} htmlFor="title" error={errors.title}>
          <Input
            id="title"
            value={form.title}
            required
            maxLength={100}
            onChange={(e) => set({ title: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })}
          />
        </FieldRow>
        <FieldRow label={t("basics.url")} htmlFor="slug" error={errors.slug} hint={slugPreview}>
          <Input
            id="slug"
            value={form.slug}
            required
            onChange={(e) => {
              setSlugTouched(true);
              set({ slug: e.target.value.toLowerCase() });
            }}
          />
        </FieldRow>
        <FieldRow
          label={t("basics.description")}
          htmlFor="description"
          error={errors.description}
          hint={t("basics.descriptionHint")}
        >
          <Textarea
            id="description"
            className="min-h-24"
            value={form.description ?? ""}
            maxLength={5000}
            onChange={(e) => set({ description: e.target.value || null })}
          />
        </FieldRow>
        <FieldRow label={t("basics.onMyPage")}>
          <Field orientation="horizontal">
            <Checkbox id="hidden" checked={form.hidden} onCheckedChange={(v) => set({ hidden: v === true })} />
            <FieldLabel htmlFor="hidden" className="font-normal">
              {t("basics.hidden")}
            </FieldLabel>
          </Field>
        </FieldRow>
      </Section>

      <Section id="duration" current={props.section}>
        <FieldRow label={t("duration.default")} htmlFor="duration-minutes" error={errors.durationMinutes}>
          <Input
            id="duration-minutes"
            type="number"
            min={5}
            max={720}
            step={5}
            className="w-40"
            value={form.durationMinutes}
            onChange={(e) => set({ durationMinutes: num(e.target.value) })}
          />
        </FieldRow>
        <FieldRow label={t("duration.alsoChoose")}>
          <div role="group" aria-label={t("duration.alsoChoose")} className="flex flex-wrap gap-x-4 gap-y-3">
            {DURATION_CHOICES.filter((d) => d !== form.durationMinutes).map((d) => (
              <Field key={d} orientation="horizontal" className="w-auto">
                <Checkbox
                  id={`extra-${d}`}
                  checked={form.extraDurations.includes(d)}
                  onCheckedChange={() => toggleExtra(d)}
                />
                <FieldLabel htmlFor={`extra-${d}`} className="font-normal">
                  {minutesText(d, locale)}
                </FieldLabel>
              </Field>
            ))}
          </div>
        </FieldRow>
        <FieldRow
          label={t("duration.interval")}
          htmlFor="interval"
          error={errors.slotIntervalMinutes}
          hint={t("duration.intervalHint")}
        >
          <Input
            id="interval"
            type="number"
            min={5}
            max={720}
            step={5}
            className="w-40"
            value={form.slotIntervalMinutes ?? ""}
            onChange={(e) => set({ slotIntervalMinutes: e.target.value === "" ? null : num(e.target.value) })}
          />
        </FieldRow>
      </Section>

      <Section id="limits" current={props.section}>
        <FieldRow label={t("limits.bufferBefore")} htmlFor="bufferBefore" error={errors.bufferBeforeMinutes}>
          <Input
            id="bufferBefore"
            type="number"
            min={0}
            max={240}
            step={5}
            className="w-40"
            value={form.bufferBeforeMinutes}
            onChange={(e) => set({ bufferBeforeMinutes: num(e.target.value) })}
          />
        </FieldRow>
        <FieldRow label={t("limits.bufferAfter")} htmlFor="bufferAfter" error={errors.bufferAfterMinutes}>
          <Input
            id="bufferAfter"
            type="number"
            min={0}
            max={240}
            step={5}
            className="w-40"
            value={form.bufferAfterMinutes}
            onChange={(e) => set({ bufferAfterMinutes: num(e.target.value) })}
          />
        </FieldRow>
        <FieldRow label={t("limits.notice")} htmlFor="notice" error={errors.minNoticeMinutes}>
          <div className="flex gap-2">
            <Input
              id="notice"
              type="number"
              min={0}
              className="w-40"
              value={notice.value}
              onChange={(e) => setNotice({ ...notice, value: num(e.target.value) })}
            />
            <Select value={notice.unit} onValueChange={(unit) => setNotice({ ...notice, unit: unit as NoticeUnit })}>
              <SelectTrigger aria-label={t("limits.noticeUnit")} className="w-28 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="minutes">{t("limits.unitMinutes")}</SelectItem>
                <SelectItem value="hours">{t("limits.unitHours")}</SelectItem>
                <SelectItem value="days">{t("limits.unitDays")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </FieldRow>
        <FieldRow label={t("limits.bookable")} htmlFor="horizonType" error={errors.horizonType}>
          <Select
            value={form.horizonType}
            onValueChange={(value) =>
              set({
                horizonType: value as EventTypeFormInput["horizonType"],
                horizonDays: form.horizonDays ?? 60,
              })
            }
          >
            <SelectTrigger id="horizonType" className="w-full max-w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="rolling_days">{t("limits.horizonRollingDays")}</SelectItem>
              <SelectItem value="rolling_business_days">{t("limits.horizonBusinessDays")}</SelectItem>
              <SelectItem value="date_range">{t("limits.horizonRange")}</SelectItem>
              <SelectItem value="unlimited">{t("limits.horizonUnlimited")}</SelectItem>
            </SelectContent>
          </Select>
          {(form.horizonType === "rolling_days" || form.horizonType === "rolling_business_days") && (
            <FormField label={t("limits.days")} htmlFor="horizonDays" error={errors.horizonDays}>
              <Input
                id="horizonDays"
                type="number"
                min={1}
                max={730}
                className="w-40"
                value={form.horizonDays ?? ""}
                onChange={(e) => set({ horizonDays: e.target.value === "" ? null : num(e.target.value) })}
              />
            </FormField>
          )}
          {form.horizonType === "date_range" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("limits.from")} htmlFor="rangeStart" error={errors.rangeStart}>
                <DatePicker
                  id="rangeStart"
                  value={form.rangeStart ?? ""}
                  onValueChange={(value) => set({ rangeStart: value || null })}
                  max={form.rangeEnd ?? undefined}
                  aria-invalid={errors.rangeStart ? true : undefined}
                />
              </FormField>
              <FormField label={t("limits.to")} htmlFor="rangeEnd" error={errors.rangeEnd}>
                <DatePicker
                  id="rangeEnd"
                  value={form.rangeEnd ?? ""}
                  onValueChange={(value) => set({ rangeEnd: value || null })}
                  min={form.rangeStart ?? undefined}
                  aria-invalid={errors.rangeEnd ? true : undefined}
                />
              </FormField>
            </div>
          )}
        </FieldRow>
        {!props.team && (
          <FieldRow label={t("limits.schedule")} htmlFor="scheduleId" error={errors.scheduleId}>
            <Select value={form.scheduleId ?? NONE} onValueChange={(value) => set({ scheduleId: fromSelect(value) })}>
              <SelectTrigger id="scheduleId" className="w-full max-w-72">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("limits.scheduleDefaultOption")}</SelectItem>
                {props.schedules.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.isDefault ? t("limits.scheduleDefaultMark", { name: s.name }) : s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FieldRow>
        )}
        <FieldRow label={t("limits.maxGuests")} htmlFor="maxGuests" error={errors.maxGuests}>
          <Input
            id="maxGuests"
            type="number"
            min={0}
            max={10}
            className="w-40"
            value={form.maxGuests}
            onChange={(e) => set({ maxGuests: num(e.target.value) })}
          />
        </FieldRow>
        <BookingLimits form={form} set={set} />
      </Section>

      <Section id="locations" current={props.section}>
        <div className="flex flex-col gap-3 py-3">
          <p className="text-sm text-muted-foreground">{t("locations.intro")}</p>
          {errors.locations && (
            <Alert variant="destructive" data-invalid>
              <AlertDescription>{errors.locations}</AlertDescription>
            </Alert>
          )}
          <ul className="flex flex-col gap-2">
            {form.locations.map((loc, i) => {
              const needs = LOCATION_NEEDS_VALUE[loc.kind];
              const requirement = LOCATION_REQUIRES[loc.kind];
              return (
                <li key={loc.kind} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{st(locationKindLabel(loc.kind, props.meetingServerName))}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => set({ locations: form.locations.filter((_, j) => j !== i) })}
                    >
                      {t("locations.remove")}
                    </Button>
                  </div>
                  {needs && (
                    <FormField
                      label={needs === "address" ? t("locations.address") : needs === "phone" ? t("locations.yourPhone") : t("locations.link")}
                      htmlFor={`location-${loc.kind}`}
                      error={errors[`locations.${i}.value`]}
                      hint={needs === "phone" ? t("locations.phoneHint") : undefined}
                    >
                      <Input
                        id={`location-${loc.kind}`}
                        value={loc.value ?? ""}
                        onChange={(e) => setLocation(i, e.target.value || null)}
                      />
                    </FormField>
                  )}
                  {loc.kind === "meeting_server" && (
                    <p className="text-xs text-muted-foreground">
                      {props.meetingServerName
                        ? t("locations.meetingServerRoom", { name: props.meetingServerName })
                        : t("locations.noMeetingServer")}
                    </p>
                  )}
                  {loc.kind === "jitsi" && (
                    <p className="text-xs text-muted-foreground">{t("locations.jitsiRoom")}</p>
                  )}
                  {loc.kind === "phone_attendee" && (
                    <p className="text-xs text-muted-foreground">{t("locations.phoneAttendee")}</p>
                  )}
                  {requirement && !props.connectedProviders.includes(requirement.provider) && (
                    <p className="text-xs text-destructive">{t(requirement.message)}</p>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex items-end gap-2">
            <FormField label={t("locations.add")} htmlFor="newLocation">
              {/* "" (Radix's empty value) shows the placeholder again after "Add". */}
              <Select value={newLocation} onValueChange={(value) => setNewLocation(value as LocationKind)}>
                <SelectTrigger id="newLocation" className="w-72">
                  <SelectValue placeholder={t("locations.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {LOCATION_KINDS.filter((k) => !usedKinds.has(k) && (k !== "meeting_server" || props.meetingServerName)).map((k) => (
                    <SelectItem key={k} value={k}>
                      {st(locationKindLabel(k, props.meetingServerName))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <Button
              type="button"
              variant="outline"
              disabled={!newLocation}
              onClick={() => {
                if (!newLocation) return;
                set({ locations: [...form.locations, { kind: newLocation, value: null }] });
                setNewLocation("");
              }}
            >
              {t("locations.addButton")}
            </Button>
          </div>
        </div>
      </Section>

      <Section id="questions" current={props.section}>
        <QuestionsEditor
          questions={(form.questions ?? []) as Question[]}
          onChange={(questions) => set({ questions })}
          errors={errors}
        />
      </Section>

      <Section id="advanced" current={props.section}>
        <AdvancedSettings form={form} set={set} errors={errors} team={props.team} />
      </Section>

      <Section id="policies" current={props.section}>
        <PolicySettings form={form} set={set} errors={errors} timeZones={timeZones} />
      </Section>

      <Section id="payments" current={props.section}>
        <PaymentSettings form={form} set={set} errors={errors} available={Boolean(props.paymentsAvailable)} />
      </Section>

      {!props.team && (
        <Section id="calendars" current={props.section}>
          {props.calendars.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">
              {t.rich("calendars.none", {
                link: (chunks) => (
                  <Link href="/calendars" className="text-foreground underline underline-offset-4">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : (
            <>
              <FieldRow label={t("calendars.conflicts")} hint={t("calendars.conflictsHint")}>
                <div role="group" aria-label={t("calendars.conflicts")} className="flex flex-col gap-2">
                  {props.calendars.map((cal) => (
                    <Field key={cal.id} orientation="horizontal">
                      <Checkbox
                        id={`conflict-${cal.id}`}
                        checked={calendarSettings.conflictCalendarIds.includes(cal.id)}
                        onCheckedChange={(v) =>
                          setCalendarSettings((c) => ({
                            ...c,
                            conflictCalendarIds:
                              v === true
                                ? [...c.conflictCalendarIds, cal.id]
                                : c.conflictCalendarIds.filter((x) => x !== cal.id),
                          }))
                        }
                      />
                      <FieldLabel htmlFor={`conflict-${cal.id}`} className="font-normal">
                        {cal.name} <span className="text-muted-foreground">({cal.account})</span>
                      </FieldLabel>
                    </Field>
                  ))}
                </div>
              </FieldRow>
              <FieldRow label={t("calendars.destination")} htmlFor="destinationCalendarId" error={errors.destinationCalendarId}>
                <Select
                  value={calendarSettings.destinationCalendarId ?? NONE}
                  onValueChange={(value) =>
                    setCalendarSettings((c) => ({ ...c, destinationCalendarId: fromSelect(value) }))
                  }
                >
                  <SelectTrigger id="destinationCalendarId" className="w-full max-w-72">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("calendars.destinationDefault")}</SelectItem>
                    {props.calendars
                      .filter((cal) => !cal.readOnly)
                      .map((cal) => (
                        <SelectItem key={cal.id} value={cal.id}>
                          {cal.name} ({cal.account})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FieldRow>
            </>
          )}
        </Section>
      )}
    </form>
  );
}
