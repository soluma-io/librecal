export type SectionKey =
  | "basics" | "hosts" | "assignment" | "duration" | "limits" | "locations" | "questions"
  | "advanced" | "policies" | "payments" | "calendars" | "workflows" | "links";

/** Translates a section's name: `(await getTranslations("eventTypes.sections"))` fits. */
export type SectionLabel = (key: SectionKey) => string;

/** ceiling: the team editor pages (Task 130) still call `editorSections` without a translator and show these English names; they pass `getTranslations("eventTypes.sections")` once translated. */
const ENGLISH_LABELS: Record<SectionKey, string> = {
  basics: "Basics",
  hosts: "Hosts",
  assignment: "Assignment",
  duration: "Duration",
  limits: "Limits",
  locations: "Locations",
  questions: "Booking questions",
  advanced: "Advanced",
  policies: "Policies",
  payments: "Payment",
  calendars: "Calendars",
  workflows: "Workflows",
  links: "Single-use links",
};

/** The sections of one editor page, in order. Team event types add Hosts or Assignment after Basics; Payment follows Policies. */
export function editorSections(
  opts: { team: boolean; isNew: boolean; managed?: boolean },
  label: SectionLabel = (key) => ENGLISH_LABELS[key],
): { key: SectionKey; label: string }[] {
  const keys: SectionKey[] = ["basics"];
  if (opts.team && !opts.isNew) keys.push(opts.managed ? "assignment" : "hosts");
  keys.push("duration", "limits", "locations", "questions", "advanced", "policies", "payments");
  if (!opts.team) keys.push("calendars");
  if (!opts.team && !opts.isNew) keys.push("workflows", "links");
  return keys.map((key) => ({ key, label: label(key) }));
}

/** The section a `?section=` value names; anything else gives `fallback` (default: the first section). */
export function resolveSection(value: string | undefined, sections: { key: SectionKey }[], fallback?: SectionKey): SectionKey {
  return sections.find((s) => s.key === value)?.key ?? fallback ?? sections[0]!.key;
}
