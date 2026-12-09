"use client";

import { Tags } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { CONFIG_FIELD_CLASS, ConfigField } from "@/components/config-fields";
import { EmptyMark } from "@/components/config-list";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerText } from "@/lib/i18n/server-text-client";
import { cn } from "@/lib/cn";
import type { MemberValues } from "../schemas";
import { setMemberAttributesAction } from "../server/actions";
import {
  type AttributeDef,
  checkMemberDraft,
  isSelectType,
  type MemberDraft,
  memberDraftOf,
  memberPayload,
  memberSummary,
  VALUE_MAX,
} from "./attribute-draft";

const FORM_ID = "member-attributes-form";
/** Radix's Select has no empty value: this one stands for "None". */
const NONE = "__none";

/**
 * A member's attribute values, for the Members table's cell: "EMEA, APAC · Senior", each
 * attribute's values in its order, the attribute names in the tooltip. The empty mark when there are none.
 */
export function MemberAttributeValues({ attributes, values, className }: { attributes: readonly AttributeDef[]; values: MemberValues; className?: string }) {
  const t = useTranslations("attributes.member");
  const summary = memberSummary(attributes, values);
  if (summary.length === 0) return <EmptyMark />;
  const items = summary.map((s) => [s.name, s.text].join(": "));
  return (
    <span aria-label={t("summaryLabel", { values: items.join("; ") })} title={items.join("\n")} className={cn("min-w-0 truncate", className)}>
      {summary.map((s) => s.text).join(" · ")}
    </span>
  );
}

/** A weight field beside a picked option: empty means no weight. */
function WeightField({ id, option, value, errorId, onChange }: { id: string; option: string; value: string; errorId?: string; onChange: (value: string) => void }) {
  const t = useTranslations("attributes.member");
  return (
    <Input
      id={id}
      value={value}
      inputMode="numeric"
      placeholder={t("weight")}
      aria-label={t("weightFor", { option })}
      aria-invalid={errorId ? true : undefined}
      aria-describedby={errorId}
      className="h-7 w-24 shrink-0 text-sm max-medium:h-9"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/**
 * Sets one team member's attribute values (rules 2, 3, 10, 11), for the Members tab: one field per
 * attribute (text, a number, one option, or several), with an optional weight per picked option.
 * Save in the footer replaces the member's values; an empty field removes that value. The server
 * checks again that the person may manage the team and that each value fits its attribute.
 */
export function MemberAttributesSheet({ teamId, member, attributes, values, closeHref }: {
  teamId: string;
  member: { id: string; name: string };
  attributes: readonly AttributeDef[];
  values: MemberValues;
  /** Where Close, Escape and a successful Save go (the Members tab). */
  closeHref: string;
}) {
  const t = useTranslations("attributes.member");
  const st = useServerText();
  const router = useRouter();
  const [draft, setDraft] = useState<MemberDraft>(() => memberDraftOf(attributes, values));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const setEntry = (attributeId: string, patch: Partial<MemberDraft[string]>) =>
    setDraft((d) => ({ ...d, [attributeId]: { ...(d[attributeId] ?? { text: "", picked: {} }), ...patch } }));

  const save = () => {
    const found = checkMemberDraft(attributes, draft);
    if (Object.keys(found).length) {
      setErrors(Object.fromEntries(Object.entries(found).map(([field, key]) => [field, t(`errors.${key}`)])));
      setMessage(null);
      return;
    }
    setErrors({});
    startSave(async () => {
      const state = await setMemberAttributesAction(teamId, member.id, memberPayload(attributes, draft));
      if (state.status === "success") return router.replace(closeHref, { scroll: false });
      setMessage(st(state.message) ?? t("failed"));
    });
  };

  const fieldId = (key: string) => `member-attribute-${key.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const weightError = (attributeId: string, optionId: string) => errors[`${attributeId}.${optionId}`];

  return (
    <ShellSheet
      icon={Tags}
      title={t("title", { name: member.name })}
      closeHref={closeHref}
      footer={attributes.length ? { action: <SheetAction form={FORM_ID}>{t("save")}</SheetAction> } : undefined}
    >
      {attributes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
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
          <p className="text-sm text-muted-foreground">{t("intro", { name: member.name })}</p>
          {attributes.map((a) => {
            const entry = draft[a.id] ?? { text: "", picked: {} };
            const id = fieldId(a.id);
            if (a.type === "text" || a.type === "number") {
              return (
                <ConfigField key={a.id} name={id} label={a.name} error={errors[a.id]}>
                  <Input
                    id={id}
                    value={entry.text}
                    maxLength={VALUE_MAX}
                    inputMode={a.type === "number" ? "decimal" : undefined}
                    className={CONFIG_FIELD_CLASS}
                    aria-invalid={errors[a.id] ? true : undefined}
                    aria-describedby={errors[a.id] ? `${id}-error` : undefined}
                    onChange={(e) => setEntry(a.id, { text: e.target.value })}
                  />
                </ConfigField>
              );
            }
            if (a.type === "single_select") {
              const [picked] = Object.keys(entry.picked);
              const option = a.options.find((o) => o.id === picked);
              const error = picked ? weightError(a.id, picked) : undefined;
              return (
                <ConfigField key={a.id} name={id} label={a.name} error={error}>
                  <div className="flex items-center gap-1.5">
                    <Select
                      value={picked ?? NONE}
                      onValueChange={(value) => setEntry(a.id, { picked: value === NONE ? {} : { [value]: entry.picked[value] ?? "" } })}
                    >
                      <SelectTrigger id={id} className={cn(CONFIG_FIELD_CLASS, "min-w-0 flex-1 data-[size=default]:h-8 max-medium:data-[size=default]:h-10")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>{t("noneOption")}</SelectItem>
                        {a.options.map((o) => (
                          <SelectItem key={o.id} value={o.id}>
                            {o.value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {option && (
                      <WeightField
                        id={`${id}-weight`}
                        option={option.value}
                        value={entry.picked[option.id] ?? ""}
                        errorId={error ? `${id}-error` : undefined}
                        onChange={(weight) => setEntry(a.id, { picked: { [option.id]: weight } })}
                      />
                    )}
                  </div>
                </ConfigField>
              );
            }
            return (
              <fieldset key={a.id} className="flex min-w-0 flex-col gap-1.5">
                <legend className="mb-1.5 text-xs text-muted-foreground">{a.name}</legend>
                <ul data-pick-list className="flex flex-col gap-1">
                  {a.options.map((o) => {
                    const checked = entry.picked[o.id] !== undefined;
                    const boxId = fieldId(`${a.id}-${o.id}`);
                    const error = weightError(a.id, o.id);
                    return (
                      <li key={o.id} className="flex flex-col gap-1">
                        <div className="flex min-h-8 items-center gap-2">
                          <Checkbox
                            id={boxId}
                            checked={checked}
                            onCheckedChange={(on) => {
                              const next = { ...entry.picked };
                              if (on === true) next[o.id] = next[o.id] ?? "";
                              else delete next[o.id];
                              setEntry(a.id, { picked: next });
                            }}
                          />
                          <label htmlFor={boxId} className="min-w-0 flex-1 truncate text-sm">
                            {o.value}
                          </label>
                          {checked && (
                            <WeightField
                              id={`${boxId}-weight`}
                              option={o.value}
                              value={entry.picked[o.id] ?? ""}
                              errorId={error ? `${boxId}-weight-error` : undefined}
                              onChange={(weight) => setEntry(a.id, { picked: { ...entry.picked, [o.id]: weight } })}
                            />
                          )}
                        </div>
                        {error && (
                          <FieldError id={`${boxId}-weight-error`} className="text-xs">
                            {error}
                          </FieldError>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            );
          })}
          {attributes.some((a) => isSelectType(a.type)) && <p className="text-xs text-muted-foreground">{t("weightHint")}</p>}
          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
        </form>
      )}
    </ShellSheet>
  );
}
