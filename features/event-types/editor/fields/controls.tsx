"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** A checkbox with its label and an optional line under it. */
export function Check({ id, label, checked, onChange, hint, disabled }: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <Field orientation="horizontal" data-disabled={disabled || undefined}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className="font-normal">
          {label}
        </FieldLabel>
        {hint && (
          <FieldDescription id={`${id}-hint`} className="text-xs">
            {hint}
          </FieldDescription>
        )}
      </FieldContent>
    </Field>
  );
}

const num = (value: string) => (value === "" ? 0 : Number(value));

/** A whole number; empty reads as 0 (the schema names a wrong one). */
export function NumberInput({ id, value, onChange, min, max, step, className = "w-40", invalid }: {
  id: string;
  value: number | null | undefined;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  invalid?: boolean;
}) {
  return (
    <Input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      className={className}
      value={value ?? ""}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${id}-error` : undefined}
      onChange={(e) => onChange(num(e.target.value))}
    />
  );
}

/** A number that may be left empty (null). */
export function OptionalNumberInput({ id, value, onChange, min, max, step, className = "w-40", invalid, disabled }: {
  id: string;
  disabled?: boolean;
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  invalid?: boolean;
}) {
  return (
    <Input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      className={className}
      value={value ?? ""}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${id}-error` : undefined}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
