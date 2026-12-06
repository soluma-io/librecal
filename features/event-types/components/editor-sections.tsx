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
