/** Allow or block list on the booker's email domain (EVT-022). */
export type EmailDomainRule = { mode: "allow" | "block"; domains: readonly string[] };

const matches = (domain: string, pattern: string): boolean =>
  pattern.startsWith("*.") ? domain.length > pattern.length - 1 && domain.endsWith(pattern.slice(1)) : domain === pattern;

/** A null rule allows everything. Compares the part after the last `@`, lower-cased; `*.acme.com` does not match `acme.com`. */
export function emailAllowed(rule: EmailDomainRule | null | undefined, email: string): boolean {
  if (!rule) return true;
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  const listed = rule.domains.some((p) => matches(domain, p.toLowerCase()));
  return rule.mode === "allow" ? listed : !listed;
}
