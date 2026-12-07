"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { CONFIG_FIELD_CLASS, ConfigField } from "@/components/config-fields";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import { useServerText } from "@/lib/i18n/server-text-client";
import { saveAttributeAction } from "../server/actions";
import {
  ATTRIBUTE_TYPES,
  type AttributeDef,
  type AttributeDraft,
  type AttributeType,
  checkDraft,
  draftField,
  draftOf,
  draftPayload,
  isSelectType,
  KEY_MAX,
  keyFrom,
  NAME_MAX,
  OPTION_MAX,
  OPTIONS_MAX,
} from "./attribute-draft";

/**
 * An attribute's definition as a form: its draft, the client checks (the server's limits), and
 * Save through `saveAttributeAction`, with the server's field errors put under their fields.
 * Shared by the New attribute sheet and an attribute's own page.
 */
export function useAttributeForm(teamId: string, attribute: AttributeDef | null, onSaved: () => void) {
  const t = useTranslations("attributes.sheet");
  const st = useServerText();
  const rows = useRef(0);
  const [initial] = useState(() => JSON.stringify(draftPayload(draftOf(attribute))));
  const [draft, setDraft] = useState<AttributeDraft>(() => draftOf(attribute));
  const [keyTouched, setKeyTouched] = useState(attribute !== null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const set = (patch: Partial<AttributeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const blank = () => ({ key: `new-${++rows.current}`, value: "" });

  const submit = () => {
    if (saving) return;
    const found = checkDraft(draft);
    if (Object.keys(found).length) {
      setErrors(Object.fromEntries(Object.entries(found).map(([field, key]) => [field, t(`errors.${key}`)])));
      setMessage(null);
      return;
    }
    startSave(async () => {
      const state = await saveAttributeAction(teamId, attribute?.id ?? null, draftPayload(draft));
      if (state.status === "success") return onSaved();
      const fields = Object.entries(state.fieldErrors ?? {}).flatMap(([field, text]) => (text ? [[draftField(field), st(text)] as const] : []));
      setErrors(Object.fromEntries(fields));
      setMessage(fields.length ? null : (st(state.message) ?? t("failed")));
    });
  };

  return {
    draft,
    errors,
    message,
    setMessage,
    saving,
    submit,
    /** Whether the draft differs from what was opened (a new attribute always does). */
    dirty: attribute === null || JSON.stringify(draftPayload(draft)) !== initial,
    setName: (name: string) => set(keyTouched ? { name } : { name, slug: keyFrom(name) }),
    setKey: (slug: string) => {
      setKeyTouched(true);
      set({ slug });
    },
    // A select starts with one empty option to fill in.
    setType: (type: AttributeType) => set(isSelectType(type) && draft.options.length === 0 ? { type, options: [blank()] } : { type }),
    setOption: (i: number, value: string) => set({ options: draft.options.map((o, j) => (j === i ? { ...o, value } : o)) }),
    addOption: () => set({ options: [...draft.options, blank()] }),
    removeOption: (i: number) => set({ options: draft.options.filter((_, j) => j !== i) }),
  };
}

export type AttributeForm = ReturnType<typeof useAttributeForm>;

/** Name, Key (filled from the name until edited, on a new attribute), Type, and a select's Options. */
export function AttributeFields({ form, formId, autoFocus }: { form: AttributeForm; formId: string; autoFocus?: boolean }) {
  const t = useTranslations("attributes.sheet");
  const types = useTranslations("attributes.types");
  const { draft, errors, message } = form;
  const id = (field: string) => `attribute-${field}`;
  const invalid = (field: string) => (errors[field] ? { "aria-invalid": true, "aria-describedby": `${id(field)}-error` } : {});
  return (
    <form
      id={formId}
      noValidate
      aria-busy={form.saving || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        form.submit();
      }}
      className="flex min-w-0 flex-col gap-4"
    >
      <ConfigField name={id("name")} label={t("name")} error={errors.name}>
        <Input
          id={id("name")}
          value={draft.name}
          required
          maxLength={NAME_MAX}
          autoFocus={autoFocus}
          className={CONFIG_FIELD_CLASS}
          {...invalid("name")}
          onChange={(e) => form.setName(e.target.value)}
        />
      </ConfigField>
      <ConfigField name={id("slug")} label={t("key")} hint={t("keyHint")} error={errors.slug}>
        <Input
          id={id("slug")}
          value={draft.slug}
          required
          maxLength={KEY_MAX}
          spellCheck={false}
          autoCapitalize="none"
          className={cn(CONFIG_FIELD_CLASS, "font-mono")}
          aria-invalid={errors.slug ? true : undefined}
          aria-describedby={errors.slug ? `${id("slug")}-error` : `${id("slug")}-hint`}
          onChange={(e) => form.setKey(e.target.value)}
        />
      </ConfigField>
      <ConfigField name={id("type")} label={t("type")} error={errors.type}>
        <Select value={draft.type} onValueChange={(value) => form.setType(value as AttributeType)}>
          <SelectTrigger id={id("type")} className={cn(CONFIG_FIELD_CLASS, "data-[size=default]:h-8 max-medium:data-[size=default]:h-10")} {...invalid("type")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ATTRIBUTE_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {types(type)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ConfigField>
      {isSelectType(draft.type) && (
        <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={errors.options ? `${id("options")}-error` : `${id("options")}-hint`}>
          <legend className="mb-1.5 text-xs text-muted-foreground">{t("options")}</legend>
          <p id={`${id("options")}-hint`} className="text-xs text-muted-foreground">
            {t("optionsHint")}
          </p>
          <ul className="flex flex-col gap-1.5">
            {draft.options.map((o, i) => {
              const field = `options.${i}`;
              return (
                <li key={o.key} className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={id(field)}
                      value={o.value}
                      maxLength={OPTION_MAX}
                      aria-label={t("option", { number: i + 1 })}
                      className={CONFIG_FIELD_CLASS}
                      {...invalid(field)}
                      onChange={(e) => form.setOption(i, e.target.value)}
                    />
                    <Button type="button" variant="ghost" size="icon-bar" aria-label={t("removeOption", { number: i + 1 })} onClick={() => form.removeOption(i)}>
                      <X aria-hidden />
                    </Button>
                  </div>
                  {errors[field] && (
                    <FieldError id={`${id(field)}-error`} className="text-xs">
                      {errors[field]}
                    </FieldError>
                  )}
                </li>
              );
            })}
          </ul>
          {draft.options.length < OPTIONS_MAX && (
            <Button type="button" variant="outline" size="bar" className="self-start" onClick={form.addOption}>
              <Plus aria-hidden />
              {t("addOption")}
            </Button>
          )}
          {errors.options && (
            <FieldError id={`${id("options")}-error`} className="text-xs">
              {errors.options}
            </FieldError>
          )}
        </fieldset>
      )}
      {message && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
