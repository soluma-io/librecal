"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { CALDAV_PRESETS } from "@/lib/integrations/caldav-presets";
import { connectCaldavAction, connectIcsAction } from "../server/actions";

export type PresetKey = keyof typeof CALDAV_PRESETS;

/** Called after a successful connect with the action's message (e.g. to close the sheet). */
type OnConnected = (message: string) => void;

/** Wraps a connect action so `onConnected` runs, inside the same transition, once it succeeds. */
function notifying(
  done: string,
  run: (prev: ActionState, formData: FormData) => Promise<ActionState>,
  onConnected?: OnConnected,
): (prev: ActionState, formData: FormData) => Promise<ActionState> {
  return async (prev, formData) => {
    const result = await run(prev, formData);
    if (result.status === "success") onConnected?.(result.message ?? done);
    return result;
  };
}

function StatusAlert({ state }: { state: ActionState }) {
  const serverText = useServerText();
  if (!state.message) return null;
  return (
    <Alert variant={state.status === "success" ? "success" : "destructive"}>
      <AlertDescription>{serverText(state.message)}</AlertDescription>
    </Alert>
  );
}

function Pending({ pending, text }: { pending: boolean; text: string }) {
  if (!pending) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      <Spinner />
      {text}
    </p>
  );
}

/** The sheet's footer action submits these forms through `id`; they carry no button of their own. */
export function CaldavForm({ id, initialPreset = "icloud", onConnected }: { id: string; initialPreset?: PresetKey; onConnected?: OnConnected }) {
  const t = useTranslations("settings.connect");
  const ta = useTranslations("settings.accounts");
  const serverText = useServerText();
  const [state, action, pending] = useActionState<ActionState, FormData>(notifying(t("done"), connectCaldavAction, onConnected), idle);
  const [preset, setPreset] = useState<PresetKey>(initialPreset);
  const [serverUrl, setServerUrl] = useState<string>(CALDAV_PRESETS[initialPreset].serverUrl);
  const errors = Object.fromEntries(Object.entries(state.fieldErrors ?? {}).map(([field, text]) => [field, serverText(text)]));
  const presetHelp: Record<PresetKey, string> = {
    icloud: t("presets.icloud"),
    fastmail: t("presets.fastmail"),
    nextcloud: t("presets.nextcloud"),
    other: t("presets.other"),
  };
  return (
    <div className="flex flex-col gap-3">
      {/* Outside the <form>: the preset is not submitted, and a Radix Select inside it would snap
          back to its first value when React resets the form after the action. */}
      <FormField label={t("provider")} htmlFor="caldav-preset">
        <Select
          value={preset}
          onValueChange={(value) => {
            const next = value as PresetKey;
            setPreset(next);
            setServerUrl(CALDAV_PRESETS[next].serverUrl);
          }}
        >
          <SelectTrigger id="caldav-preset" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(CALDAV_PRESETS).map(([key, p]) => (
              <SelectItem key={key} value={key}>
                {key === "other" ? ta("otherCaldav") : p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <p className="text-xs text-muted-foreground">{presetHelp[preset]}</p>
      <form id={id} action={action} onSubmit={(e) => pending && e.preventDefault()} className="flex flex-col gap-3">
        <FormField label={t("serverUrl")} htmlFor="caldav-url" error={errors.serverUrl}>
          <Input id="caldav-url" name="serverUrl" type="url" required value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} />
        </FormField>
        <FormField label={t("username")} htmlFor="caldav-username" error={errors.username}>
          <Input id="caldav-username" name="username" autoComplete="username" required />
        </FormField>
        <FormField label={t("password")} htmlFor="caldav-password" error={errors.password} hint={t("passwordHint")}>
          <Input id="caldav-password" name="password" type="password" autoComplete="current-password" required />
        </FormField>
        <StatusAlert state={state} />
        <Pending pending={pending} text={t("connecting")} />
      </form>
    </div>
  );
}

export function IcsFeedForm({ id, onConnected }: { id: string; onConnected?: OnConnected }) {
  const t = useTranslations("settings.connect");
  const serverText = useServerText();
  const [state, action, pending] = useActionState<ActionState, FormData>(notifying(t("done"), connectIcsAction, onConnected), idle);
  return (
    <form id={id} action={action} onSubmit={(e) => pending && e.preventDefault()} className="flex flex-col gap-3">
      <FormField label={t("feedLabel")} htmlFor="ics-url" error={serverText(state.fieldErrors?.url)} hint={t("feedHint")}>
        <Input id="ics-url" name="url" type="text" inputMode="url" placeholder={t("feedPlaceholder")} required />
      </FormField>
      <StatusAlert state={state} />
      <Pending pending={pending} text={t("adding")} />
    </form>
  );
}
