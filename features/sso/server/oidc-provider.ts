import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { oidcProvider } from "@/db/schema";
import { DEFAULT_ORGANIZATION_ID } from "@/db/schema/organization";
import { forgetOrganizationEntries, isMultiTenant, organizationCacheKey, requireOrganization } from "@/db/tenant";
import { type Cipher, cipherFromEnv } from "@/lib/crypto/encryption";
import type { Env, OidcProvider } from "@/lib/env";
import { TtlCache } from "@/lib/ttl-cache";
import { ORG_CLAIM, ORG_CLAIM_SCOPE, ORG_SCOPE_PREFIX } from "@/lib/auth/oidc";

/**
 * The OpenID Connect provider each organization signs in through (AUTH-007, ADR-0023). A row of
 * `oidc_provider` when the operator set one; else, for the `default` organization only, the
 * OIDC_* variables, so a server with one organization keeps what it had. Other organizations have
 * no provider until the operator sets one.
 */

/** Associated data of the sealed client secret (with the organization, see lib/crypto). */
export const OIDC_SECRET_AAD = "oidc_provider:client_secret";

export type OrganizationOidcProvider = OidcProvider & {
  /** The identity provider's organization whose people may sign in here; null: anyone of the issuer. */
  requiredOrgClaim: string | null;
  /** The operator requires sign-in through this provider only. */
  locked: boolean;
  /** Where it comes from: a row of the organization, or the environment (`default` only). */
  source: "organization" | "environment";
};

export type ProviderEnv = Partial<Pick<Env, "oidc" | "ENCRYPTION_KEY" | "ENCRYPTION_KEY_PREVIOUS">>;

function organizationCipher(env: ProviderEnv, organizationId: string): Cipher {
  if (!env.ENCRYPTION_KEY) throw new Error("ENCRYPTION_KEY is needed to read or save an identity provider's secret.");
  return cipherFromEnv({ ENCRYPTION_KEY: env.ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS: env.ENCRYPTION_KEY_PREVIOUS }).forOrganization(organizationId);
}

/**
 * The scopes to ask for: the stored ones, plus, when the organization is checked, the scope that
 * brings its claim and Zitadel's scope that limits its sign-in page to that organization's people
 * (`urn:zitadel:iam:org:id:{id}`). The claim check in the callback still decides: a client can
 * leave a scope out.
 */
export function scopesFor(scopes: readonly string[], requiredOrgClaim: string | null): string[] {
  const all = new Set(scopes.length ? scopes : ["openid"]);
  all.add("openid");
  if (requiredOrgClaim) {
    all.add(ORG_CLAIM_SCOPE);
    all.add(`${ORG_SCOPE_PREFIX}${requiredOrgClaim}`);
  }
  return [...all];
}

/**
 * Reads the current organization's provider (row-level security shows only its row). Uncached; see
 * `organizationOidcProvider`. The secret opens with the organization's cipher, so a sealed value
 * copied from another organization's row doesn't open.
 */
export async function loadOidcProvider(db: DbOrTx, env: ProviderEnv, organizationId: string, cipher?: Cipher): Promise<OrganizationOidcProvider | null> {
  const [row] = await db.select().from(oidcProvider).where(eq(oidcProvider.organizationId, organizationId));
  if (row) {
    const opener = cipher ?? organizationCipher(env, organizationId);
    return {
      issuer: row.issuer,
      clientId: row.clientId,
      clientSecret: opener.decrypt(row.clientSecretSealed, OIDC_SECRET_AAD),
      name: row.name,
      scopes: scopesFor(row.scopes, row.requiredOrgClaim),
      requiredOrgClaim: row.requiredOrgClaim,
      locked: row.oidcOnly,
      source: "organization",
    };
  }
  if (organizationId === DEFAULT_ORGANIZATION_ID && env.oidc) return { ...env.oidc, requiredOrgClaim: null, locked: false, source: "environment" };
  return null;
}

/** Short: the operator's CLI writes from another process, so a change shows within this. */
const OIDC_PROVIDER_TTL_MS = 30_000;
const globalCaches = globalThis as unknown as { __meetpadOidcProviderCache?: TtlCache<OrganizationOidcProvider | null> };
const cache = (globalCaches.__meetpadOidcProviderCache ??= new TtlCache<OrganizationOidcProvider | null>(OIDC_PROVIDER_TTL_MS, 1000));

/** The organization the provider is read for: the current one, or `default` on a server with one. */
export async function providerOrganization(): Promise<string> {
  return isMultiTenant() ? requireOrganization() : DEFAULT_ORGANIZATION_ID;
}

/** The current organization's provider, cached briefly per organization. */
export async function organizationOidcProvider(db: DbOrTx, env: ProviderEnv): Promise<OrganizationOidcProvider | null> {
  const organizationId = await providerOrganization();
  return cache.get(await organizationCacheKey("oidc-provider"), () => loadOidcProvider(db, env, organizationId));
}

/** Drops the current organization's cached provider in this process. */
export function forgetOidcProvider(): void {
  forgetOrganizationEntries(cache);
}

/** Drops every organization's cached provider in this process (tests). */
export function resetOidcProviderCache(): void {
  cache.clear();
}

/** A provider's identity for the auth instance cache: a changed row gets a fresh instance. */
export function oidcProviderKey(provider: OrganizationOidcProvider | null): string {
  if (!provider) return "none";
  // A digest of the secret, not the secret, so a rotated secret also gets a fresh instance.
  const secret = createHash("sha256").update(provider.clientSecret).digest("base64url").slice(0, 16);
  return JSON.stringify([provider.source, provider.issuer, provider.clientId, secret, provider.name, provider.scopes, provider.requiredOrgClaim, provider.locked]);
}

export type OidcProviderInput = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  name?: string;
  scopes?: string[];
  requiredOrgClaim?: string | null;
  oidcOnly?: boolean;
};

/** The organization claim the check reads, for messages and the CLI. */
export { ORG_CLAIM };

/**
 * Sets the current organization's provider (the operator's CLI). Runs as that organization: the
 * row and the seal carry it.
 */
export async function saveOidcProvider(db: DbOrTx, env: ProviderEnv, organizationId: string, input: OidcProviderInput): Promise<void> {
  const issuer = input.issuer.replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(issuer)) throw new Error("The issuer must be an http(s) URL.");
  if (!input.clientId.trim() || !input.clientSecret) throw new Error("The client id and secret are required.");
  const scopes = input.scopes?.length ? [...new Set(input.scopes)] : ["openid", "email", "profile"];
  if (!scopes.includes("openid")) throw new Error("The scopes must include openid.");
  const requiredOrgClaim = input.requiredOrgClaim?.trim() || null;
  // It also goes into a scope (urn:zitadel:iam:org:id:{id}): an id, never a list of scopes.
  if (requiredOrgClaim && !/^[A-Za-z0-9_-]{1,128}$/.test(requiredOrgClaim)) throw new Error("The required organization is an id of letters, digits, _ and -.");
  const values = {
    issuer,
    clientId: input.clientId.trim(),
    clientSecretSealed: organizationCipher(env, organizationId).encrypt(input.clientSecret, OIDC_SECRET_AAD),
    name: input.name?.trim() || "Single sign-on",
    scopes,
    requiredOrgClaim,
    oidcOnly: input.oidcOnly ?? false,
  };
  await db
    .insert(oidcProvider)
    .values({ organizationId, ...values })
    .onConflictDoUpdate({ target: oidcProvider.organizationId, set: { ...values, updatedAt: new Date() } });
}

/** Removes the current organization's provider row (the `default` organization falls back to OIDC_*). */
export async function removeOidcProvider(db: DbOrTx, organizationId: string): Promise<boolean> {
  const removed = await db.delete(oidcProvider).where(eq(oidcProvider.organizationId, organizationId)).returning({ organizationId: oidcProvider.organizationId });
  return removed.length > 0;
}
