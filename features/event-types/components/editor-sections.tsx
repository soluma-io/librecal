import type { ReactNode } from "react";
import { FieldDescription, FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";

export type SectionKey =
  | "basics" | "hosts" | "assignment" | "duration" | "limits" | "locations" | "questions"
  | "advanced" | "policies" | "calendars" | "workflows" | "links";

export const SECTION_LABELS: Record<SectionKey, string> = {
  basics: "Basics",
  hosts: "Hosts",
  assignment: "Assignment",
  duration: "Duration",
  limits: "Limits",
  locations: "Locations",
  questions: "Booking questions",
  advanced: "Advanced",
  policies: "Policies",
  calendars: "Calendars",
  workflows: "Workflows",
  links: "Single-use links",
};

/** The sections of one editor page, in order. Team event types add Hosts or Assignment after Basics. */
export function editorSections(opts: { team: boolean; isNew: boolean; managed?: boolean }): { key: SectionKey; label: string }[] {
  const keys: SectionKey[] = ["basics"];
  if (opts.team && !opts.isNew) keys.push(opts.managed ? "assignment" : "hosts");
  keys.push("duration", "limits", "locations", "questions", "advanced", "policies");
  if (!opts.team) keys.push("calendars");
  if (!opts.team && !opts.isNew) keys.push("workflows", "links");
  return keys.map((key) => ({ key, label: SECTION_LABELS[key] }));
}

/** The section a `?section=` value names; anything else gives `fallback` (default: the first section). */
export function resolveSection(value: string | undefined, sections: { key: SectionKey }[], fallback?: SectionKey): SectionKey {
  return sections.find((s) => s.key === value)?.key ?? fallback ?? sections[0]!.key;
}

/** The page body under the bars: the section list beside the form column (the list is a row of tabs below 1100 px). */
export function EditorBody({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <div className="-mt-4 grid gap-x-8 gap-y-4 wide:mt-0 wide:grid-cols-[220px_minmax(0,1fr)]">
      {nav}
      <div className="flex min-w-0 max-w-[760px] flex-col gap-4 wide:pt-4">{children}</div>
    </div>
  );
}

/** One field of a section: label and help text on the left, the control on the right, a rule under it. */
export function Row({ label, htmlFor, hint, error, children }: {
  label: string; htmlFor?: string; hint?: ReactNode; error?: string; children: ReactNode;
}) {
  return (
    <div data-invalid={error ? true : undefined} className="grid gap-x-8 gap-y-1.5 border-b border-border py-3 medium:grid-cols-[200px_minmax(0,1fr)]">
      <div className="flex flex-col gap-0.5 medium:pt-1.5">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm font-medium">{label}</Label>
        ) : (
          <span className="text-sm font-medium">{label}</span>
        )}
        {hint && !error && <FieldDescription className="text-xs">{hint}</FieldDescription>}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        {children}
        {error && <FieldError id={htmlFor ? `${htmlFor}-error` : undefined}>{error}</FieldError>}
      </div>
    </div>
  );
}
