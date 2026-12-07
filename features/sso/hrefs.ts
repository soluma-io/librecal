/**
 * The SSO section's sheets are addressed by a `sheet` search parameter on whatever page hosts the
 * section (today `/admin/security?tab=sso`), so the section can move without changing its links.
 */
export const SSO_SHEET_NEW = "sso-new";
const PROVIDER_PREFIX = "sso:";

export const ssoProviderSheet = (providerId: string): string => `${PROVIDER_PREFIX}${providerId}`;

/** Which sheet a `sheet` value opens: "new", a provider's id, or none. */
export function parseSsoSheet(value: string | undefined): { kind: "new" } | { kind: "provider"; providerId: string } | null {
  if (value === SSO_SHEET_NEW) return { kind: "new" };
  if (value?.startsWith(PROVIDER_PREFIX)) return { kind: "provider", providerId: value.slice(PROVIDER_PREFIX.length) };
  return null;
}

/** `base` with `sheet` set (or removed), keeping its other parameters. */
export function ssoHref(base: string, sheet?: string): string {
  const [path, query = ""] = base.split("?");
  const params = new URLSearchParams(query);
  if (sheet) params.set("sheet", sheet);
  else params.delete("sheet");
  const q = params.toString();
  return q ? `${path}?${q}` : path;
}
