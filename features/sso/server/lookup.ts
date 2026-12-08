import { eq, isNotNull } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { ssoProvider } from "@/db/schema";
import { allowsIdpInitiated, domainCovers } from "@/lib/auth/saml";

/**
 * Read-only lookups the sign-in path needs (lib/auth/auth.ts, the sign-in page). Kept apart from
 * the admin service so Better Auth's setup doesn't load the admin code.
 */

export const splitDomains = (domain: string): string[] =>
  domain
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

/** Whether the sign-in page offers "Sign in with SSO". Says only that some provider exists. */
export async function hasSamlProvider(db: DbOrTx): Promise<boolean> {
  return (await db.$count(ssoProvider, isNotNull(ssoProvider.samlConfig))) > 0;
}

/**
 * The SAML provider that signs in addresses at `domain`. Admins can't save overlapping domains,
 * so at most one matches; the most specific wins should old rows overlap.
 */
export async function findSamlProviderForDomain(db: DbOrTx, domain: string): Promise<string | null> {
  const rows = await db.select({ providerId: ssoProvider.providerId, domain: ssoProvider.domain }).from(ssoProvider).where(isNotNull(ssoProvider.samlConfig));
  let best: { providerId: string; length: number } | null = null;
  for (const row of rows) {
    for (const claimed of splitDomains(row.domain)) {
      if (domainCovers(claimed, domain) && (!best || claimed.length > best.length)) best = { providerId: row.providerId, length: claimed.length };
    }
  }
  return best?.providerId ?? null;
}

/** The domains a provider signs in, or null when it no longer exists. */
export async function samlProviderDomains(db: DbOrTx, providerId: string): Promise<string[] | null> {
  const [row] = await db.select({ domain: ssoProvider.domain }).from(ssoProvider).where(eq(ssoProvider.providerId, providerId));
  return row ? splitDomains(row.domain) : null;
}

/** Whether a provider accepts sign-ins started at the identity provider (see `allowsIdpInitiated`). */
export async function samlProviderAllowsIdpInitiated(db: DbOrTx, providerId: string): Promise<boolean> {
  const [row] = await db.select({ samlConfig: ssoProvider.samlConfig }).from(ssoProvider).where(eq(ssoProvider.providerId, providerId));
  if (!row?.samlConfig) return false;
  try {
    return allowsIdpInitiated(JSON.parse(row.samlConfig) as { idpInitiatedCallbackUrl?: string });
  } catch {
    return false;
  }
}
