/**
 * The From header of an outgoing email. On a server with one organization it is SMTP_FROM, or a
 * workflow step's sender name with SMTP_FROM's address. On a server with several (ADR-0023) every
 * organization shares that address, so a name always says whose mail it is and through which
 * app: `"Acme via Meetpad"`, and a step's own name becomes `"Acme Support via Meetpad"`, so an
 * organization can't send as a bare "PayPal" from the server's address.
 */

/** The app's name in a From header when the sender address carries no display name. */
export const DEFAULT_SENDER_APP = "Meetpad";

const NAME_MAX = 64;

/**
 * `name` made safe inside a quoted display name: no quotes, backslashes or angle brackets, control
 * characters (line breaks among them) turned into spaces, whitespace collapsed, at most 64 characters.
 */
export function headerSafeName(name: string): string {
  return (
    name
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/["\\<>]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, NAME_MAX)
      .trim()
  );
}

/** The address of `Name <address>` or of a bare address. */
export function addressOf(from: string): string {
  return (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim();
}

/** The display name of `Name <address>` (quotes removed); undefined for a bare address. */
export function displayNameOf(from: string): string | undefined {
  const match = /^(.*?)<[^<>]+>\s*$/.exec(from);
  const name = match?.[1].trim().replace(/^"(.*)"$/, "$1").trim();
  return name || undefined;
}

/** `"name" <address of from>`; `from` as it is when the safe name comes out empty. */
function withDisplayName(from: string, name: string): string {
  const safe = headerSafeName(name);
  return safe ? `"${safe}" <${addressOf(from)}>` : from;
}

export type SenderInput = {
  /** The configured sender: SMTP_FROM, or an organization's own SMTP sender. */
  from: string;
  /** A workflow step's sender name. */
  fromName?: string;
  /** Set on a server with several organizations. */
  multiTenant?: boolean;
  /** The organization's name, on a server with several, when it sends through the shared SMTP. */
  organizationName?: string;
};

export function fromHeader({ from, fromName, multiTenant, organizationName }: SenderInput): string {
  if (!multiTenant) return fromName ? withDisplayName(from, fromName) : from;
  const app = headerSafeName(displayNameOf(from) ?? "") || DEFAULT_SENDER_APP;
  const name = headerSafeName(fromName ?? "") || headerSafeName(organizationName ?? "");
  return name ? `"${name} via ${app}" <${addressOf(from)}>` : from;
}
