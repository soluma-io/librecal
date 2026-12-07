"use client";

import { Plus, Tags, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { CONFIG_FIELD_CLASS, ConfigField } from "@/components/config-fields";
import { TopBarMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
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
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerText } from "@/lib/i18n/server-text-client";
import { cn } from "@/lib/cn";
import { deleteAttributeAction, saveAttributeAction } from "../server/actions";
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

const FORM_ID = "attribute-form";

/**
 * One attribute, opened from its row or from New attribute (rules 2, 3, 10, 11): name, key
 * (filled from the name until edited, on a new one), type, and for a select its options. Save in
 * the footer (Mod+Enter); Delete behind the footer's ⋮, after a confirm. Saving or deleting
 * returns to the list.
 */
export function AttributeSheet({ teamId, attribute, closeHref }: { teamId: string; attribute: AttributeDef | null; closeHref: string }) {
  const t = useTranslations("attributes.sheet");
  const types = useTranslations("attributes.types");
  const st = useServerText();
  const router = useRouter();
  const rows = useRef(0);
  const [draft, setDraft] = useState<AttributeDraft>(() => draftOf(attribute));
  const [keyTouched, setKeyTouched] = useState(attribute !== null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [deleting, startDelete] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const close = () => router.replace(closeHref, { scroll: false });

  const set = (patch: Partial<AttributeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setOption = (i: number, value: string) => set({ options: draft.options.map((o, j) => (j === i ? { ...o, value } : o)) });
  const blank = () => ({ key: `new-${++rows.current}`, value: "" });
  const addOption = () => set({ options: [...draft.options, blank()] });
  const removeOption = (i: number) => set({ options: draft.options.filter((_, j) => j !== i) });

  const save = () => {
    const found = checkDraft(draft);
    if (Object.keys(found).length) {
      setErrors(Object.fromEntries(Object.entries(found).map(([field, key]) => [field, t(`errors.${key}`)])));
      setMessage(null);
      return;
    }
    startSave(async () => {
      const state = await saveAttributeAction(teamId, attribute?.id ?? null, draftPayload(draft));
      if (state.status === "success") return close();
      const fields = Object.entries(state.fieldErrors ?? {}).flatMap(([field, text]) => (text ? [[draftField(field), st(text)] as const] : []));
      setErrors(Object.fromEntries(fields));
      setMessage(fields.length ? null : (st(state.message) ?? t("failed")));
    });
  };

  const remove = () =>
    startDelete(async () => {
      if (!attribute) return;
      const state = await deleteAttributeAction(teamId, attribute.id);
      setConfirming(false);
      if (state.status === "success") return close();
      setMessage(st(state.message) ?? t("failed"));
    });

  const id = (field: string) => `attribute-${field}`;
  const invalid = (field: string) => (errors[field] ? { "aria-invalid": true, "aria-describedby": `${id(field)}-error` } : {});
  const select = isSelectType(draft.type);

  return (
    <>
      <ShellSheet
        icon={Tags}
        title={attribute?.name ?? t("newTitle")}
        closeHref={closeHref}
        footer={{
          menu: attribute && (
            <TopBarMenu label={t("moreActions")}>
              <DropdownMenuItem variant="destructive" disabled={deleting} onSelect={() => setConfirming(true)}>
                <Trash2 aria-hidden />
                {t("delete")}
              </DropdownMenuItem>
            </TopBarMenu>
          ),
          action: <SheetAction form={FORM_ID}>{t("save")}</SheetAction>,
        }}
      >
        <form
          id={FORM_ID}
          noValidate
          aria-busy={saving || undefined}
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving) save();
          }}
          className="flex flex-col gap-4"
        >
          <ConfigField name={id("name")} label={t("name")} error={errors.name}>
            <Input
              id={id("name")}
              value={draft.name}
              required
              maxLength={NAME_MAX}
              autoFocus={attribute === null}
              className={CONFIG_FIELD_CLASS}
              {...invalid("name")}
              onChange={(e) => {
                const name = e.target.value;
                set(keyTouched ? { name } : { name, slug: keyFrom(name) });
              }}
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
              onChange={(e) => {
                setKeyTouched(true);
                set({ slug: e.target.value });
              }}
            />
          </ConfigField>
          <ConfigField name={id("type")} label={t("type")} error={errors.type}>
            <Select
              value={draft.type}
              onValueChange={(value) => {
                const type = value as AttributeType;
                // A select starts with one empty option to fill in.
                set(isSelectType(type) && draft.options.length === 0 ? { type, options: [blank()] } : { type });
              }}
            >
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
          {select && (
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
                          onChange={(e) => setOption(i, e.target.value)}
                        />
                        <Button type="button" variant="ghost" size="icon-bar" aria-label={t("removeOption", { number: i + 1 })} onClick={() => removeOption(i)}>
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
                <Button type="button" variant="outline" size="bar" className="self-start" onClick={addOption}>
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
      </ShellSheet>
      {attribute && (
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("deleteTitle", { name: attribute.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={deleting}
                onClick={(e) => {
                  e.preventDefault();
                  remove();
                }}
              >
                {t("delete")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
