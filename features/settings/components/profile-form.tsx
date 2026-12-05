"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { FieldRow, InvalidMark, SECTION_LINK_CLASS, SECTION_NAV_CLASS, SectionLayout } from "@/components/section-layout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/cn";
import { initials } from "../display";
import { SETTINGS_SECTIONS, type SettingsSectionKey, sectionsWithErrors } from "../sections";
import type { Profile } from "../server/service";
import { type ProfileActionState, saveProfileAction } from "../server/actions";
import { ThemeTiles, TimeFormatField, ZoneClock } from "./preference-controls";

const FORM_ID = "profile-settings";
const WEEK_START_LABELS: Record<number, string> = { 0: "Sunday", 1: "Monday", 6: "Saturday" };
const LOCALE_LABELS: Record<string, string> = { en: "English", tr: "Türkçe" };
const FIELD_CLASS = "h-8 rounded-md";

type SelectFieldProps = {
  id: string;
  label: string;
  error?: string;
  defaultValue: string;
  options: Record<string, string>;
  invalid: Record<string, unknown>;
};

/**
 * A labelled shadcn Select that submits `id` as its field name. Keyed on the saved value: Radix
 * resets to its mount-time value when React resets the form after the action, so it must remount
 * once a save changes the value (a native <select> followed its new `defaultValue` on its own).
 */
function SelectField({ id, label, error, defaultValue, options, invalid }: SelectFieldProps) {
  return (
    <FieldRow label={label} htmlFor={id} error={error}>
      <Select key={defaultValue} name={id} defaultValue={defaultValue}>
        <SelectTrigger id={id} className={cn("w-full data-[size=default]:h-8", FIELD_CLASS)} {...invalid}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([value, optionLabel]) => (
            <SelectItem key={value} value={value}>
              {optionLabel}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldRow>
  );
}

type ProfileFormProps = {
  profile: Profile;
  timeZones: string[];
  /** Public host shown before the username, e.g. "cal.example.com". */
  host: string;
  isAdmin: boolean;
  /** The section shown; the others stay mounted (hidden), so Save sends every field. */
  section: SettingsSectionKey;
  /** The account deletion section's body; it holds its own forms, so it sits outside this one. */
  children: ReactNode;
};

/** One section: its heading and its field rows; hidden unless it is the one shown. */
function Section({ id, current, children }: { id: SettingsSectionKey; current: SettingsSectionKey; children: ReactNode }) {
  const label = SETTINGS_SECTIONS.find((s) => s.key === id)!.label;
  return (
    <section id={id} data-section={id} aria-labelledby={`${id}-title`} hidden={current !== id} className="flex flex-col">
      <h2 id={`${id}-title`} className={cn("pb-1 text-sm font-semibold", id === "danger" && "text-destructive")}>
        {label}
      </h2>
      {children}
    </section>
  );
}

/**
 * The Settings page: Save in the top bar, the section list beside one section at a time (Profile,
 * Region and time, Appearance, Booking, Delete account), each section's fields as label and control rows.
 */
export function ProfileForm({ profile, timeZones, host, isAdmin, section, children }: ProfileFormProps) {
  const [dirty, setDirty] = useState(false);
  const [timeZone, setTimeZone] = useState(profile.timeZone);
  const [timeFormat, setTimeFormat] = useState(String(profile.timeFormat));
  const [state, action, pending] = useActionState<ProfileActionState, FormData>(async (prev, formData) => {
    const result = await saveProfileAction(prev, formData);
    if (result.status === "success") setDirty(false);
    return result;
  }, { status: "idle" });
  // The saved theme is applied by <ThemeSync> in the dashboard layout after revalidation.
  const errors = useMemo(() => state.fieldErrors ?? {}, [state]);
  const markDirty = () => setDirty(true);
  const invalid = (name: string) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  const router = useRouter();
  const pathname = usePathname();
  const show = (key: SettingsSectionKey) => router.replace(`${pathname}?section=${key}`, { scroll: false });

  // A server error shows only in its own row, which may sit in a hidden section. The list marks the
  // sections holding one, and after a save the page shows the first of them if the shown one has none.
  const invalidSections = useMemo(() => sectionsWithErrors(errors), [errors]);
  const handled = useRef(state);
  useEffect(() => {
    if (handled.current === state) return;
    handled.current = state;
    if (invalidSections.length > 0 && !invalidSections.includes(section))
      router.replace(`${pathname}?section=${invalidSections[0]}`, { scroll: false });
  }, [state, invalidSections, section, router, pathname]);

  return (
    <>
      <PageHeader
        className="-mb-4"
        title={
          <span className="flex items-center gap-2">
            <Settings data-icon="settings" className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
            Settings
          </span>
        }
        status={dirty && "Unsaved changes"}
        actions={
          <Button size="bar" type="submit" form={FORM_ID} disabled={pending}>
            {pending && <Spinner />}
            {pending ? "Saving…" : "Save settings"}
          </Button>
        }
      />
      <SectionLayout
        nav={
          <nav aria-label="Settings sections" data-shell="view-row" className={SECTION_NAV_CLASS}>
            {SETTINGS_SECTIONS.map((s) => (
              <Link
                key={s.key}
                href={`${pathname}?section=${s.key}`}
                replace
                scroll={false}
                aria-current={s.key === section ? "page" : undefined}
                data-invalid={invalidSections.includes(s.key) || undefined}
                className={SECTION_LINK_CLASS}
              >
                <span className="flex items-center gap-1.5">
                  {s.label}
                  {invalidSections.includes(s.key) && <InvalidMark />}
                </span>
              </Link>
            ))}
          </nav>
        }
      >
        {state.message && (
          <Alert variant={state.status === "success" ? "success" : "destructive"}>
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}
        <form
          id={FORM_ID}
          action={action}
          onChange={markDirty}
          // A browser can't focus an invalid field in a hidden section: show that section instead.
          onInvalidCapture={(event) => {
            const hidden = (event.target as HTMLElement).closest<HTMLElement>("[data-section][hidden]");
            if (hidden?.dataset.section) show(hidden.dataset.section as SettingsSectionKey);
          }}
          className="flex flex-col"
        >
          <Section id="profile" current={section}>
            <div className="flex items-center gap-3 border-b border-border py-3">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
                {initials(profile.name)}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">{profile.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {profile.email}
                  {isAdmin && " · Instance administrator"}
                </span>
              </div>
            </div>
            <FieldRow label="Name" htmlFor="name" hint="Shown on your booking page and in emails." error={errors.name}>
              <Input id="name" name="name" defaultValue={profile.name} required maxLength={100} className={FIELD_CLASS} {...invalid("name")} />
            </FieldRow>
            <FieldRow label="Username" htmlFor="username" hint="Your booking page's address." error={errors.username}>
              <InputGroup className={cn(FIELD_CLASS, "has-[>[data-align=inline-start]]:[&>input]:pl-3")}>
                <InputGroupAddon className="h-full max-w-[55%] self-stretch rounded-l-[7px] border-r border-input bg-background px-3 font-normal">
                  <span className="truncate">{host}/</span>
                </InputGroupAddon>
                <InputGroupInput
                  id="username"
                  name="username"
                  defaultValue={profile.username ?? ""}
                  required
                  minLength={3}
                  maxLength={32}
                  className="h-full px-3"
                  {...invalid("username")}
                />
              </InputGroup>
            </FieldRow>
          </Section>

          <Section id="region" current={section}>
            <FieldRow label="Time zone" htmlFor="timeZone" hint="Your booking page opens in the invitee's own time zone; this one is yours." error={errors.timeZone}>
              <div className="relative">
                <Combobox
                  key={profile.timeZone}
                  id="timeZone"
                  name="timeZone"
                  options={timeZoneOptions(timeZones, profile.timeZone)}
                  defaultValue={profile.timeZone}
                  onValueChange={(value) => {
                    setTimeZone(value);
                    markDirty();
                  }}
                  searchPlaceholder="Search time zones…"
                  emptyText="No time zone found."
                  className={cn(FIELD_CLASS, "pr-36 [&>svg]:hidden")}
                  {...invalid("timeZone")}
                />
                <ZoneClock
                  timeZone={timeZone}
                  hour12={timeFormat === "12"}
                  className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground"
                />
              </div>
            </FieldRow>
            <SelectField id="locale" label="Language" error={errors.locale} defaultValue={profile.locale} options={LOCALE_LABELS} invalid={invalid("locale")} />
            <SelectField
              id="weekStart"
              label="Week starts on"
              error={errors.weekStart}
              defaultValue={String(profile.weekStart)}
              options={WEEK_START_LABELS}
              invalid={invalid("weekStart")}
            />
            <FieldRow label="Time format" labelId="timeFormat-label" error={errors.timeFormat}>
              <TimeFormatField
                labelledBy="timeFormat-label"
                defaultValue={String(profile.timeFormat)}
                onValueChange={(value) => {
                  setTimeFormat(value);
                  markDirty();
                }}
                invalid={Boolean(errors.timeFormat)}
              />
            </FieldRow>
          </Section>

          <Section id="appearance" current={section}>
            <FieldRow label="Theme" labelId="theme-label" hint="Only changes how the dashboard looks to you." error={errors.theme}>
              <ThemeTiles labelledBy="theme-label" defaultValue={profile.theme} onValueChange={markDirty} />
            </FieldRow>
          </Section>

          <Section id="booking" current={section}>
            <FieldRow
              label="Allow group bookings with you"
              htmlFor="allowDynamicGroup"
              hint={`Teammates can be booked together with you, e.g. ${host}/${profile.username ?? "you"}+teammate, on your default schedule.`}
              error={errors.allowDynamicGroup}
            >
              <Switch
                key={String(profile.allowDynamicGroup)}
                id="allowDynamicGroup"
                name="allowDynamicGroup"
                defaultChecked={profile.allowDynamicGroup}
                onCheckedChange={markDirty}
                aria-describedby="allowDynamicGroup-hint"
                className="medium:mt-1.5"
              />
            </FieldRow>
          </Section>
        </form>
        <Section id="danger" current={section}>
          {children}
        </Section>
      </SectionLayout>
    </>
  );
}
