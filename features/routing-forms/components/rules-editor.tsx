"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { FormField } from "@/components/form-field";
import { RowMenu } from "@/components/overflow-menu";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { RoutingAction, RoutingCondition, RoutingField, RoutingOperator, RoutingRule } from "@/db/schema/routing";
import { useServerText } from "@/lib/i18n/server-text-client";
import { MAX_CONDITIONS, MAX_RULES, OPERATOR_LABELS, operatorsFor } from "../schemas";
import type { EventTypeOption } from "../server/service";
import { ActionPicker } from "./action-picker";

type Errors = Partial<Record<string, string>>;
/** Radix Select items can't have an empty value; this stands in for "nothing chosen yet". */
const NONE = "__none";
const fromSelect = (v: string) => (v === NONE ? "" : v);

type Props = {
  rules: RoutingRule[];
  fallback: RoutingAction;
  fields: RoutingField[];
  eventTypes: EventTypeOption[];
  onChange: (next: RoutingRule[]) => void;
  onFallbackChange: (next: RoutingAction) => void;
  errors: Errors;
};

function ValueInput({
  id,
  condition,
  field,
  onChange,
  error,
}: {
  id: string;
  condition: RoutingCondition;
  field: RoutingField | undefined;
  onChange: (value: string[]) => void;
  error?: string;
}) {
  const t = useTranslations("routingForms.rules");
  const { operator, value } = condition;
  if (operator === "between") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <FormField label={t("from")} htmlFor={`${id}-lo`} error={error}>
          <Input
            id={`${id}-lo`}
            type="number"
            step="any"
            value={value[0] ?? ""}
            onChange={(e) => onChange([e.target.value, value[1] ?? ""])}
          />
        </FormField>
        <FormField label={t("to")} htmlFor={`${id}-hi`}>
          <Input
            id={`${id}-hi`}
            type="number"
            step="any"
            value={value[1] ?? ""}
            onChange={(e) => onChange([value[0] ?? "", e.target.value])}
          />
        </FormField>
      </div>
    );
  }
  if (operator === "in") {
    return (
      <FormField label={t("values")} htmlFor={id} error={error}>
        <Textarea
          id={id}
          className="min-h-20"
          value={value.join("\n")}
          onChange={(e) =>
            onChange(
              e.target.value
                .split("\n")
                .map((v) => v.trimStart())
                .slice(0, 50),
            )
          }
        />
      </FormField>
    );
  }
  if ((operator === "equals" || operator === "not_equals") && field && field.options.length > 0) {
    return (
      <FormField label={t("value")} htmlFor={id} error={error}>
        <Select value={value[0] || NONE} onValueChange={(v) => onChange([fromSelect(v)])}>
          <SelectTrigger id={id} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t("choose")}</SelectItem>
            {field.options
              .filter((o) => o.trim() !== "")
              .map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </FormField>
    );
  }
  const numeric = operator === "gt" || operator === "lt" || field?.type === "number";
  return (
    <FormField label={t("value")} htmlFor={id} error={error}>
      <Input
        id={id}
        type={numeric ? "number" : "text"}
        step={numeric ? "any" : undefined}
        maxLength={200}
        value={value[0] ?? ""}
        onChange={(e) => onChange([e.target.value])}
      />
    </FormField>
  );
}

function ConditionRow({
  id,
  condition,
  fields,
  onChange,
  onRemove,
  errors,
  errorPath,
}: {
  id: string;
  condition: RoutingCondition;
  fields: RoutingField[];
  onChange: (next: RoutingCondition) => void;
  onRemove: () => void;
  errors: Errors;
  errorPath: string;
}) {
  const t = useTranslations("routingForms.rules");
  const serverText = useServerText();
  const field = fields.find((f) => f.key === condition.field);
  const operators = field ? operatorsFor(field.type) : [];
  const pickField = (key: string) => {
    const next = fields.find((f) => f.key === key);
    const allowed = next ? operatorsFor(next.type) : [];
    const operator: RoutingOperator = allowed.includes(condition.operator)
      ? condition.operator
      : (allowed[0] ?? "equals");
    onChange({ field: key, operator, value: operator === condition.operator ? condition.value : [] });
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2 rounded-md border border-border p-2">
      <FormField label={t("question")} htmlFor={`${id}-field`} error={serverText(errors[`${errorPath}.field`])}>
        <Select value={condition.field || NONE} onValueChange={(v) => pickField(fromSelect(v))}>
          <SelectTrigger id={`${id}-field`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t("choose")}</SelectItem>
            {fields
              .filter((f) => f.key !== "")
              .map((f) => (
                <SelectItem key={f.key} value={f.key}>
                  {f.label || f.key}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={t("condition")} htmlFor={`${id}-op`}>
        <Select
          value={condition.operator}
          onValueChange={(v) => onChange({ ...condition, operator: v as RoutingOperator, value: [] })}
        >
          <SelectTrigger id={`${id}-op`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(operators.length > 0 ? operators : [condition.operator]).map((op) => (
              <SelectItem key={op} value={op}>
                {serverText(OPERATOR_LABELS[op])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <Button
        type="button"
        variant="ghost"
        size="icon-bar"
        className="mt-6"
        aria-label={t("removeCondition")}
        onClick={onRemove}
      >
        <Trash2 aria-hidden />
      </Button>
      <div className="col-span-3">
        <ValueInput
          id={`${id}-value`}
          condition={condition}
          field={field}
          onChange={(value) => onChange({ ...condition, value })}
          error={serverText(errors[`${errorPath}.value`])}
        />
      </div>
    </div>
  );
}

/** "Rule n" (or "Fallback"), the condition, the target, a ⋮. */
// A rule's row: name, conditions, route, ⋮. On a phone the name and ⋮ share the first line and the
// rest stack under them at full width (docs/04-development/ui-shell.md, rows on a phone).
const ROW =
  "grid grid-cols-[minmax(0,1fr)_28px] items-start gap-x-3 gap-y-2 border-b border-border py-2 medium:grid-cols-[60px_minmax(0,1fr)_minmax(0,1fr)_28px]";
const FULL = "min-w-0 max-medium:col-span-2";

/** Ordered routing rules with AND/OR conditions (RTE-002). The first matching rule wins; the fallback is last. */
export function RulesEditor({ rules, fallback, fields, eventTypes, onChange, onFallbackChange, errors }: Props) {
  const t = useTranslations("routingForms.rules");
  const serverText = useServerText();
  const update = (i: number, patch: Partial<RoutingRule>) =>
    onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const addRule = () =>
    onChange([
      ...rules,
      {
        id: crypto.randomUUID(),
        match: "all",
        conditions: [{ field: fields[0]?.key ?? "", operator: "equals", value: [] }],
        action: { kind: "event_type", eventTypeId: eventTypes[0]?.id ?? "" },
      },
    ]);

  return (
    <section className="flex flex-col" aria-labelledby="rules-heading">
      <h2 id="rules-heading" className="flex h-8 items-center text-xs font-medium text-muted-foreground">
        {t("heading")}
      </h2>
      <ol className="flex flex-col">
        {rules.map((rule, i) => (
          <li key={rule.id} className={ROW}>
            <h3 className="flex h-8 items-center text-sm font-medium">{t("rule", { n: i + 1 })}</h3>
            <div className={cn(FULL, "flex flex-col gap-2")}>
              {errors[`rules.${i}.conditions`] && (
                <p className="text-sm text-destructive">{serverText(errors[`rules.${i}.conditions`])}</p>
              )}
              <FormField label={t("when")} htmlFor={`rule-${i}-match`}>
                <Select value={rule.match} onValueChange={(v) => update(i, { match: v as RoutingRule["match"] })}>
                  <SelectTrigger id={`rule-${i}-match`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("matchAll")}</SelectItem>
                    <SelectItem value="any">{t("matchAny")}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              {rule.conditions.map((c, j) => (
                <ConditionRow
                  key={j}
                  id={`rule-${i}-c${j}`}
                  condition={c}
                  fields={fields}
                  errors={errors}
                  errorPath={`rules.${i}.conditions.${j}`}
                  onChange={(next) => update(i, { conditions: rule.conditions.map((x, k) => (k === j ? next : x)) })}
                  onRemove={() => update(i, { conditions: rule.conditions.filter((_, k) => k !== j) })}
                />
              ))}
              {rule.conditions.length < MAX_CONDITIONS && (
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  onClick={() =>
                    update(i, {
                      conditions: [...rule.conditions, { field: fields[0]?.key ?? "", operator: "equals", value: [] }],
                    })
                  }
                >
                  <Plus aria-hidden />
                  {t("addCondition")}
                </Button>
              )}
            </div>
            <div className={FULL}>
              <ActionPicker
                idPrefix={`rule-${i}-action`}
                label={t("thenRoute")}
                action={rule.action}
                eventTypes={eventTypes}
                errors={errors}
                errorPath={`rules.${i}.action`}
                onChange={(action) => update(i, { action })}
              />
            </div>
            <div data-row-menu className="max-medium:col-start-2 max-medium:row-start-1">
              <RowMenu label={t("rowLabel", { n: i + 1 })}>
                <DropdownMenuItem disabled={i === 0} onSelect={() => move(i, -1)}>
                  <ArrowUp aria-hidden />
                  {t("moveUp")}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={i === rules.length - 1} onSelect={() => move(i, 1)}>
                  <ArrowDown aria-hidden />
                  {t("moveDown")}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => onChange(rules.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden />
                  {t("remove")}
                </DropdownMenuItem>
              </RowMenu>
            </div>
          </li>
        ))}
        <li aria-labelledby="fallback-heading" className={ROW}>
          <h3 id="fallback-heading" className="flex h-8 items-center text-sm font-medium">
            {t("fallback")}
          </h3>
          <p className={cn(FULL, "flex min-h-8 items-center text-sm text-muted-foreground")}>
            {rules.length > 0 ? t("noMatch") : t("everyone")}
          </p>
          <div className={FULL}>
            <ActionPicker
              idPrefix="fallback"
              label={t("routeTo")}
              action={fallback}
              eventTypes={eventTypes}
              errors={errors}
              errorPath="fallback"
              onChange={onFallbackChange}
            />
          </div>
          <span aria-hidden className="max-medium:hidden" />
        </li>
      </ol>
      <div className="flex flex-wrap items-center gap-3 py-2">
        {rules.length < MAX_RULES && (
          <Button type="button" variant="outline" onClick={addRule}>
            <Plus aria-hidden />
            {t("add")}
          </Button>
        )}
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
      </div>
    </section>
  );
}
