import type { ReactNode } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/cn";

/**
 * A field's label on every signed-in page (ui-shell.md §7): small and grey above its field, as on the settings forms.
 * Headings name a section; a label only names its field, so it never competes with them.
 */
export const FIELD_LABEL_CLASS = "text-xs font-normal text-muted-foreground";

/**
 * Label + control + hint/error, built from shadcn Field parts. The error id is
 * `${htmlFor}-error` so controls can point `aria-describedby` at it. `tone="public"` is for the
 * signed-out pages (booking, sign-in), which keep the booker's card look: a darker label.
 */
export function FormField({
  label,
  htmlFor,
  error,
  hint,
  className,
  tone = "app",
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  className?: string;
  tone?: "app" | "public";
  children: ReactNode;
}) {
  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={htmlFor} className={cn(tone === "app" && FIELD_LABEL_CLASS)}>{label}</FieldLabel>
      {children}
      {hint && !error && <FieldDescription>{hint}</FieldDescription>}
      {error && <FieldError id={`${htmlFor}-error`}>{error}</FieldError>}
    </Field>
  );
}
