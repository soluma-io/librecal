/** The two parts of a booker's name when the event type splits the name field (EVT-009). */
export type NameParts = { firstName: string; lastName: string };

/** Splits a full name on its first space: "Ada King Lovelace" is "Ada" and "King Lovelace". */
export function splitFullName(name: string | undefined): NameParts {
  const trimmed = (name ?? "").trim();
  const at = trimmed.search(/\s/);
  if (at < 0) return { firstName: trimmed, lastName: "" };
  return { firstName: trimmed.slice(0, at), lastName: trimmed.slice(at + 1).trim() };
}

/** The first and last name to start the form with: given parts win, otherwise the full name is split. */
export function nameParts(source: { name?: string; firstName?: string | null; lastName?: string | null }): NameParts {
  if (source.firstName || source.lastName) return { firstName: source.firstName?.trim() ?? "", lastName: source.lastName?.trim() ?? "" };
  return splitFullName(source.name);
}

/** The full name the server stores next to the parts: both parts joined by one space. */
export const joinName = (parts: NameParts): string => [parts.firstName.trim(), parts.lastName.trim()].filter(Boolean).join(" ");
