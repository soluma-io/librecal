/** Pure two-factor rules, shared by the session gate, the setup screens and their tests. */

/**
 * Whether a signed-in member must set up two-factor before using the app: the instance requires
 * it and they have none. With OIDC_ONLY nobody signs in with a password or an email link, so the
 * identity provider owns the second factor and the requirement does not apply.
 */
export function needsTwoFactorSetup({ required, enabled, oidcOnly }: { required: boolean; enabled: boolean; oidcOnly: boolean }): boolean {
  return required && !enabled && !oidcOnly;
}

/** The secret of an `otpauth://` URI in groups of four, for typing into an authenticator app by hand. */
export function manualKey(totpUri: string): string {
  let secret: string | null = null;
  try {
    secret = new URL(totpUri).searchParams.get("secret");
  } catch {
    return "";
  }
  return secret ? (secret.match(/.{1,4}/g) ?? []).join(" ") : "";
}

/** Backup codes as plain text: a heading, then one code per line. */
export function backupCodesText(heading: string, codes: readonly string[]): string {
  return `${heading}\n\n${codes.join("\n")}\n`;
}
