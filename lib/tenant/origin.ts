import { requireOrganization } from "@/db/tenant";
import { getEnv } from "@/lib/env";
import { domainDirectory, originForHost } from "./domains";
import { isMultiTenant } from "./mode";

/**
 * The origins an organization answers on (ADR-0023): its primary host first, with APP_URL's
 * scheme and port. On a server with one organization, APP_URL itself. An organization with no
 * host serves on APP_URL as well.
 */
export async function organizationOrigins(organizationId: string, appUrl: string = getEnv().APP_URL): Promise<{ primary: string; others: string[] }> {
  if (!isMultiTenant()) return { primary: appUrl, others: [] };
  const { primary, hosts } = await domainDirectory().hostsFor(organizationId);
  const origins = hosts.map((host) => originForHost(host, appUrl));
  const main = primary ? originForHost(primary, appUrl) : (origins[0] ?? appUrl);
  return { primary: main, others: origins.filter((origin) => origin !== main) };
}

/**
 * The base of every link Meetpad builds for the current organization (`runAsTenant`'s, or the
 * request's): its primary origin, so an email a job sends, an ICS file or a webhook payload
 * points at the organization's own host. Use this instead of APP_URL for links; APP_URL is the
 * server's own address (and the one organization's, on a server with one). Jobs pass their own
 * `appUrl` (their deps' env) rather than reading the process environment.
 */
export async function organizationAppUrl(organizationId?: string, appUrl: string = getEnv().APP_URL): Promise<string> {
  if (!isMultiTenant()) return appUrl;
  return (await organizationOrigins(organizationId ?? (await requireOrganization()), appUrl)).primary;
}
