import { LOCKABLE_FIELDS, type LockableField } from "@/features/teams/schemas";
import { type SectionKey, sectionOfField } from "./sections";

/**
 * What a managed copy's notice says on one section of the editor: Basics always names the URL
 * (members share the template's); any section names the locked settings it shows; a section with
 * none of them says its settings are the member's own.
 */
export type ManagedNotice =
  | { kind: "url" }
  | { kind: "urlAndFields"; fields: LockableField[] }
  | { kind: "fields"; fields: LockableField[] }
  | { kind: "own" };

export function managedNoticeFor(section: SectionKey | null, lockedFields: readonly string[]): ManagedNotice {
  const fields = lockedFields.filter(
    (f): f is LockableField => f in LOCKABLE_FIELDS && LOCKABLE_FIELDS[f as LockableField].some((key) => sectionOfField(key) === section),
  );
  if (section === "basics") return fields.length ? { kind: "urlAndFields", fields } : { kind: "url" };
  return fields.length ? { kind: "fields", fields } : { kind: "own" };
}
