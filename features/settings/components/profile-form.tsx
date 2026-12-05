"use client";

import { Settings } from "lucide-react";
import { type ReactNode, useActionState, useState } from "react";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/cn";
import { initials } from "../display";
import type { Profile } from "../server/service";
import { type ProfileActionState, saveProfileAction } from "../server/actions";
import { ThemeTiles, TimeFormatField, ZoneClock } from "./preference-controls";
import { SettingsSection, settingsCardClass } from "./settings-section";

const FORM_ID = "profile-settings";
const WEEK_START_LABELS: Record<number, string> = { 0: "Sunday", 1: "Monday", 6: "Saturday" };
const LOCALE_LABELS: Record<string, string> = { en: "English", tr: "Türkçe" };
const FIELD_CLASS = "h-8 rounded-md";
const fieldsCardClass = cn(settingsCardClass, "flex flex-col gap-4 p-3");

const SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "region", label: "Region and time" },
  { id: "appearance", label: "Appearance" },
  { id: "booking", label: "Booking" },
  { id: "danger", label: "Delete account" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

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
    <FormField label={label} htmlFor={id} error={error}>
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
    </FormField>
  );
}

type ProfileFormProps = {
  profile: Profile;
  timeZones: string[];
  /** Public host shown before the username, e.g. "cal.example.com". */
  host: string;
  isAdmin: boolean;
  /** The account deletion section's body; it holds its own forms, so it sits outside this one. */
  children: ReactNode;
};

/** Page header (with the save button) and the Profile, Region, Appearance and Booking sections. */
export function ProfileForm({ profile, timeZones, host, isAdmin, children }: ProfileFormProps) {
  const [section, setSection] = useState<SectionId>("profile");
  const [dirty, setDirty] = useState(false);
  const [timeZone, setTimeZone] = useState(profile.timeZone);
  const [timeFormat, setTimeFormat] = useState(String(profile.timeFormat));
  const [state, action, pending] = useActionState<ProfileActionState, FormData>(async (prev, formData) => {
    const result = await saveProfileAction(prev, formData);
    if (result.status === "success") setDirty(false);
    return result;
  }, { status: "idle" });
  // The saved theme is applied by <ThemeSync> in the dashboard layout after revalidation.
  const errors = state.fieldErrors ?? {};
  const markDirty = () => setDirty(true);
  const invalid = (name: string) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});

  return (
    <>
      <PageHeader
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
      <div className="grid items-start gap-4 medium:grid-cols-[200px_minmax(0,1fr)] medium:gap-8">
        <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto medium:sticky medium:top-[calc(var(--shell-bar)+1rem)] medium:flex-col">
          {SECTIONS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={section === item.id ? "location" : undefined}
              onClick={() => setSection(item.id)}
              className="flex h-7 shrink-0 items-center rounded-md px-2 text-left text-sm whitespace-nowrap hover:bg-accent/60 aria-[current=location]:bg-accent aria-[current=location]:font-medium"
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="flex max-w-[720px] min-w-0 flex-col gap-4">
          {state.message && (
            <Alert variant={state.status === "success" ? "success" : "destructive"}>
              <AlertDescription>{state.message}</AlertDescription>
            </Alert>
          )}
      <form id={FORM_ID} action={action} onChange={markDirty} className="flex flex-col gap-4">
        <SettingsSection stacked id="profile" title="Profile" description="Shown on your booking page and in emails.">
          <div className={fieldsCardClass}>
            <div className="flex items-center gap-4">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
                {initials(profile.name)}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-semibold">{profile.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {profile.email}
                  {isAdmin && " · Instance administrator"}
                </span>
              </div>
            </div>
            <div className="grid gap-4 medium:grid-cols-2">
              <FormField label="Name" htmlFor="name" error={errors.name}>
                <Input id="name" name="name" defaultValue={profile.name} required maxLength={100} className={FIELD_CLASS} {...invalid("name")} />
              </FormField>
              <FormField label="Username" htmlFor="username" error={errors.username}>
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
              </FormField>
            </div>
          </div>
        </SettingsSection>

        <SettingsSection stacked id="region" title="Region and time" description="Your booking page opens in the invitee's own time zone; these are yours.">
          <div className={cn(fieldsCardClass, "grid gap-4 medium:grid-cols-2")}>
            <FormField label="Time zone" htmlFor="timeZone" error={errors.timeZone}>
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
            </FormField>
            <SelectField id="locale" label="Language" error={errors.locale} defaultValue={profile.locale} options={LOCALE_LABELS} invalid={invalid("locale")} />
            <SelectField
              id="weekStart"
              label="Week starts on"
              error={errors.weekStart}
              defaultValue={String(profile.weekStart)}
              options={WEEK_START_LABELS}
              invalid={invalid("weekStart")}
            />
            <div className="flex flex-col gap-1.5">
              <TimeFormatField
                defaultValue={String(profile.timeFormat)}
                onValueChange={(value) => {
                  setTimeFormat(value);
                  markDirty();
                }}
                invalid={Boolean(errors.timeFormat)}
              />
              {errors.timeFormat && <FieldError>{errors.timeFormat}</FieldError>}
            </div>
          </div>
        </SettingsSection>

        <SettingsSection stacked id="appearance" title="Appearance" description="Only changes how the dashboard looks to you.">
          <div className={settingsCardClass}>
            <ThemeTiles defaultValue={profile.theme} onValueChange={markDirty} />
            {errors.theme && <FieldError className="px-6 pb-4">{errors.theme}</FieldError>}
          </div>
        </SettingsSection>

        <SettingsSection stacked id="booking" title="Booking" description="How others can book you.">
          <div className={cn(settingsCardClass, "flex items-center gap-4 p-3")}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label htmlFor="allowDynamicGroup" className="text-sm font-medium">
                Allow group bookings with you
              </label>
              <span id="allowDynamicGroup-hint" className="text-xs text-muted-foreground">
                Teammates can be booked together with you, e.g. {host}/{profile.username ?? "you"}+teammate, on your default schedule.
              </span>
            </div>
            <Switch
              key={String(profile.allowDynamicGroup)}
              id="allowDynamicGroup"
              name="allowDynamicGroup"
              defaultChecked={profile.allowDynamicGroup}
              onCheckedChange={markDirty}
              aria-describedby="allowDynamicGroup-hint"
            />
          </div>
        </SettingsSection>
      </form>
          <SettingsSection stacked id="danger" title="Delete account" description="This can't be undone." danger>
            {children}
          </SettingsSection>
        </div>
      </div>
    </>
  );
}
