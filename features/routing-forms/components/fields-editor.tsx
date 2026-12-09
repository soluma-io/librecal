"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormField } from "@/components/form-field";
import { RowMenu } from "@/components/overflow-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { RoutingField, RoutingFieldType } from "@/db/schema/routing";
import { cn } from "@/lib/cn";
import { useServerText } from "@/lib/i18n/server-text-client";
import { FIELD_HAS_OPTIONS, FIELD_LABELS, FIELD_TYPES, MAX_FIELDS } from "../schemas";

type Props = {
  fields: RoutingField[];
  onChange: (next: RoutingField[]) => void;
  errors: Partial<Record<string, string>>;
};

const keyFrom = (label: string, taken: Set<string>): string => {
  const base =
    label
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/^[^a-z]+/, "")
      .slice(0, 30) || "field";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
};

/**
 * One row per question: the question over its identifier, each with its visible label, then type,
 * required or optional, a ⋮. On a phone the
 * two fields take the row and the meta (type, required, ⋮) is one line under them, each on the
 * 32 px line its control sits on, the ⋮ at the end.
 */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_auto_28px] items-center gap-x-3 gap-y-2 py-2 medium:grid-cols-[minmax(0,1fr)_160px_120px_28px] medium:items-start";

/** A question's field labels: one 20 px line over each field. */
const LABEL = "h-5 text-[13px] font-medium";
/** The row's meta sits on its first field's line from 600 px: below that field's label (20 px and the 4 px gap). */
const BESIDE_FIELD = "medium:mt-6";

/** Routing-form questions. The identifier is also the URL parameter for prefill and headless routing. */
export function FieldsEditor({ fields, onChange, errors: rawErrors }: Props) {
  const t = useTranslations("routingForms.fields");
  const serverText = useServerText();
  const errors = Object.fromEntries(Object.entries(rawErrors).map(([key, message]) => [key, serverText(message)]));
  const [newType, setNewType] = useState<RoutingFieldType>("text");
  const update = (i: number, patch: Partial<RoutingField>) =>
    onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= fields.length) return;
    const next = [...fields];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <section className="flex flex-col" aria-labelledby="fields-heading">
      <h2 id="fields-heading" className="flex h-8 items-center text-sm font-medium">
        {t("heading")}
      </h2>
      {errors.fields && (
        <Alert variant="destructive">
          <AlertDescription>{errors.fields}</AlertDescription>
        </Alert>
      )}
      <ol className="flex flex-col">
        {fields.map((f, i) => {
          const error = errors[`fields.${i}.label`] ?? errors[`fields.${i}.key`];
          return (
            <li key={i} className="border-b border-border">
              <div className={ROW} data-meta-line>
                <div className="col-span-3 flex min-w-0 flex-col gap-1 medium:col-span-1">
                  <FieldLabel htmlFor={`f-label-${i}`} className={LABEL}>
                    {t("question", { n: i + 1 })}
                  </FieldLabel>
                  <Input
                    id={`f-label-${i}`}
                    aria-invalid={errors[`fields.${i}.label`] ? true : undefined}
                    placeholder={t("placeholder")}
                    value={f.label}
                    maxLength={200}
                    onChange={(e) => update(i, { label: e.target.value })}
                  />
                  <FieldLabel htmlFor={`f-key-${i}`} className={cn(LABEL, "mt-1")}>
                    {t("identifierLabel")}
                  </FieldLabel>
                  <Input
                    id={`f-key-${i}`}
                    aria-label={t("identifier", { n: i + 1 })}
                    aria-invalid={errors[`fields.${i}.key`] ? true : undefined}
                    placeholder={t("identifierPlaceholder")}
                    className="font-mono text-muted-foreground"
                    value={f.key}
                    maxLength={40}
                    onChange={(e) => update(i, { key: e.target.value.toLowerCase() })}
                  />
                  {error && (
                    <p role="alert" className="text-xs text-destructive">
                      {error}
                    </p>
                  )}
                </div>
                <span className={cn("flex h-8 items-center text-sm text-muted-foreground", BESIDE_FIELD)}>{serverText(FIELD_LABELS[f.type])}</span>
                {/* One setting on or off: a switch (ui-shell §7). */}
                <label className={cn("flex h-8 items-center gap-2 text-sm", BESIDE_FIELD)}>
                  <Switch
                    checked={f.required}
                    aria-label={t("requiredLabel", { n: i + 1 })}
                    onCheckedChange={(required) => update(i, { required })}
                  />
                  {t("required")}
                </label>
                <div className={BESIDE_FIELD}>
                  <RowMenu label={f.label || t("rowFallback", { n: i + 1 })}>
                    <DropdownMenuItem disabled={i === 0} onSelect={() => move(i, -1)}>
                      <ArrowUp aria-hidden />
                      {t("moveUp")}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={i === fields.length - 1} onSelect={() => move(i, 1)}>
                      <ArrowDown aria-hidden />
                      {t("moveDown")}
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => onChange(fields.filter((_, j) => j !== i))}>
                      <Trash2 aria-hidden />
                      {t("remove")}
                    </DropdownMenuItem>
                  </RowMenu>
                </div>
              </div>
              {FIELD_HAS_OPTIONS.has(f.type) && (
                <div className="pb-3">
                  <FormField label={t("options")} htmlFor={`f-options-${i}`} error={errors[`fields.${i}.options`]}>
                    <Textarea
                      id={`f-options-${i}`}
                      className="min-h-20"
                      value={f.options.join("\n")}
                      onChange={(e) =>
                        update(i, {
                          options: e.target.value
                            .split("\n")
                            .map((o) => o.trimStart())
                            .slice(0, 50),
                        })
                      }
                    />
                  </FormField>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {fields.length < MAX_FIELDS && (
        <div className="flex items-center gap-2 py-2">
          <Select value={newType} onValueChange={(v) => setNewType(v as RoutingFieldType)}>
            <SelectTrigger id="newFieldType" aria-label={t("newType")} className="w-auto min-w-0 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FIELD_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {serverText(FIELD_LABELS[type])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              onChange([
                ...fields,
                {
                  key: keyFrom(FIELD_LABELS[newType].split(" (")[0], new Set(fields.map((f) => f.key))),
                  label: "",
                  type: newType,
                  required: false,
                  options: [],
                },
              ])
            }
          >
            <Plus aria-hidden />
            {t("add")}
          </Button>
        </div>
      )}
    </section>
  );
}
