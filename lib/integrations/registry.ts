import type { Env } from "@/lib/env";
import { caldav, icsFeed } from "./caldav";
import { google } from "./google";
import { microsoft } from "./microsoft";
import { oidcCaldav } from "./oidc-caldav";
import type { FetchLike, ProviderDefinition, ProviderId, TokenEndpoint } from "./types";
import { zoom } from "./zoom";

/**
 * All providers, in display order. A plain map: no code generation, no dynamic imports.
 * Credential types are erased here; every stored credential is re-validated with the
 * provider's `credentialSchema` before use.
 */
export const PROVIDERS = { google, microsoft, caldav, ics_feed: icsFeed, zoom, oidc_caldav: oidcCaldav } as unknown as Record<ProviderId, ProviderDefinition<unknown>>;

export const isProviderId = (id: string): id is ProviderId => Object.hasOwn(PROVIDERS, id);

export function getProvider(id: string): ProviderDefinition<unknown> {
  if (!isProviderId(id)) throw new Error(`Unknown provider "${id}"`);
  return PROVIDERS[id];
}

/** OAuth providers need their client configured at runtime; others are always available (INT-013). */
export function isProviderConfigured(provider: ProviderDefinition<unknown>, env: Env): boolean {
  return provider.auth !== "oauth2" || Boolean(provider.client?.(env));
}

export function listProviders(env: Env) {
  return Object.values(PROVIDERS).map((provider) => ({ provider, configured: isProviderConfigured(provider, env) }));
}

/** Microsoft endpoints include the tenant (MICROSOFT_TENANT_ID). */
export function resolveOAuthUrls(provider: ProviderDefinition<unknown>, env: Env) {
  const tenant = env.oauth.microsoft?.tenantId ?? "common";
  const fill = (url: string) => url.replace("{tenant}", encodeURIComponent(tenant));
  return provider.oauth ? { ...provider.oauth, authorizeUrl: fill(provider.oauth.authorizeUrl), tokenUrl: fill(provider.oauth.tokenUrl) } : undefined;
}

/**
 * Where a provider refreshes tokens: its static token URL, or one found at runtime (OpenID
 * Connect discovery for the sign-in provider's calendars, INT-017). Undefined when it has none.
 */
export async function resolveTokenEndpoint(provider: ProviderDefinition<unknown>, env: Env, fetch: FetchLike): Promise<TokenEndpoint | undefined> {
  if (provider.tokenEndpoint) return provider.tokenEndpoint(env, fetch);
  return resolveOAuthUrls(provider, env);
}

/** The provider's name as people see it on this instance. */
export const providerDisplayName = (provider: ProviderDefinition<unknown>, env: Env): string => provider.displayName?.(env) ?? provider.name;
