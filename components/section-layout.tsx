import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { FieldDescription, FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";

/**
 * A page of sections under the bars: the section list beside the column that shows one section at a
 * time (the list is a row of tabs in the view row below 1100 px). The event type editor and Settings use it.
 */
export function SectionLayout({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <div className="-mt-4 grid gap-x-8 gap-y-4 wide:mt-0 wide:grid-cols-[220px_minmax(0,1fr)]">
      {nav}
      <div className="flex min-w-0 max-w-[760px] flex-col gap-4 wide:pt-4">{children}</div>
    </div>
  );
}

/**
 * The section list: a sticky row of tabs in the view row below 1100 px, a column beside the form from
 * there. Its links carry `aria-current="page"` on the shown section.
 */
export const SECTION_NAV_CLASS =
  "sticky top-[calc(var(--shell-bar)+1px)] z-10 -mx-4 flex h-[var(--shell-row)] items-center gap-1 overflow-x-auto border-b border-border bg-background px-4 wide:top-[calc(var(--shell-bar)+1rem)] wide:z-0 wide:mx-0 wide:h-auto wide:flex-col wide:items-stretch wide:self-start wide:overflow-visible wide:border-b-0 wide:px-0";
export const SECTION_LINK_CLASS =
  "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-accent/60 aria-[current=page]:bg-accent aria-[current=page]:font-medium wide:h-8 wide:justify-between";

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
      <div className="flex flex-col gap-0.5 medium:pt-1.5">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm font-medium">{label}</Label>
        ) : (
          <span id={labelId} className="text-sm font-medium">{label}</span>
        )}
        {hint && !error && <FieldDescription id={htmlFor ? `${htmlFor}-hint` : undefined} className="text-xs">{hint}</FieldDescription>}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        {children}
        {error && <FieldError id={htmlFor ? `${htmlFor}-error` : undefined}>{error}</FieldError>}
      </div>
    </div>
  );
}
