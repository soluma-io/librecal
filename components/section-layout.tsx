import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { FieldDescription, FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";

/**
 * An editor's section list (the event type editor): a sticky row of tabs under the top bar, PageFrame's
 * `tabs`, like every row of tabs; the form below shows one section at a time. Its links carry
 * `aria-current="page"` on the shown section.
 */
export const SECTION_NAV_CLASS =
  "sticky top-[calc(var(--shell-bar)+1px)] z-10 flex h-[var(--shell-row)] shrink-0 items-stretch gap-1 overflow-x-auto border-b border-border bg-background px-2 [scrollbar-width:none]";
export const SECTION_LINK_CLASS =
  "flex h-full shrink-0 items-center gap-1.5 px-2 text-sm whitespace-nowrap text-muted-foreground outline-offset-[-2px] hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-1px_0_var(--foreground)]";

/** The dot and the spoken word that mark a section holding a field with an error. */
export function InvalidMark() {
  const t = useTranslations("ui.sectionLayout");
  return (
    <>
      <span aria-hidden className="size-1.5 rounded-full bg-destructive" />
      <span className="sr-only">{t("hasErrors")}</span>
    </>
  );
}

/** One field of a section: label and help text on the left, the control on the right, a rule under it. */
export function FieldRow({ label, htmlFor, labelId, hint, error, children }: {
  label: string; htmlFor?: string;
  /** For a control a `<label>` can't name (a radio group): the label's id, for its `aria-labelledby`. */
  labelId?: string;
  hint?: ReactNode; error?: string; children: ReactNode;
}) {
  return (
    <div data-invalid={error ? true : undefined} className="grid gap-x-8 gap-y-1.5 border-b border-border py-3 medium:grid-cols-[200px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-0.5 medium:pt-1.5">
        {htmlFor ? (
          <Label data-row-label htmlFor={htmlFor} className="text-sm font-medium">{label}</Label>
        ) : (
          <span id={labelId} className="text-sm font-medium">{label}</span>
        )}
        {hint && !error && <FieldDescription id={htmlFor ? `${htmlFor}-hint` : undefined} className="text-xs [overflow-wrap:anywhere]">{hint}</FieldDescription>}
      </div>
      <div data-field-control className="flex min-w-0 flex-col gap-1.5">
        {children}
        {error && <FieldError id={htmlFor ? `${htmlFor}-error` : undefined}>{error}</FieldError>}
      </div>
    </div>
  );
}
