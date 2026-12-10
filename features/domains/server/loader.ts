import "server-only";
import { eq } from "drizzle-orm";
import { getOwnerDb } from "@/db/client";
import { organization } from "@/db/schema";
import { entitlementsFor } from "@/lib/entitlements";
import { getEnv } from "@/lib/env";
import { challengeName } from "@/lib/tenant/dns";
import { isMultiTenant } from "@/lib/tenant/mode";
import { baseDomainFor } from "@/lib/tenant/offers";
import { cnameTargetFor, type DomainView, GRACE_MS, listDomains, MAX_CUSTOM_DOMAINS } from "./service";

/**
 * What the Domains section of Settings > General needs (ADR-0023, Stage 7), read from the page's
 * query: `domains=add` opens the Add panel, `domain={host}` opens a domain's panel with its DNS
 * records. The names are the section's own, so it can sit beside other sections.
 */

export const DOMAINS_SHEET_PARAM = "domains";
export const DOMAIN_PARAM = "domain";

export type DomainRecords = {
  /** `_meetpad-challenge.{host}` TXT `{token}`: proves the organization controls the host. */
  txt: { name: string; value: string };
  /** `{host}` CNAME `{the organization's subdomain}`: sends the host's visitors to this server. */
  cname: { name: string; value: string } | null;
};

export type DomainsSectionData = {
  domains: DomainView[];
  /** The organization's plan includes custom domains (always, on a server without plans). */
  allowed: boolean;
  /** At MAX_CUSTOM_DOMAINS: no more can be added. */
  full: boolean;
  /** What a custom domain's CNAME points at: the organization's own subdomain on this server (`cnameTargetFor`). */
  cnameTarget: string | null;
  graceHours: number;
  sheet: { kind: "add" } | { kind: "domain"; domain: DomainView; records: DomainRecords | null } | null;
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function recordsFor(domain: DomainView, cnameTarget: string | null): DomainRecords | null {
  if (domain.kind !== "custom" || !domain.token) return null;
  return { txt: { name: challengeName(domain.host), value: domain.token }, cname: cnameTarget ? { name: domain.host, value: cnameTarget } : null };
}

/**
 * Null on a server with one organization: it has no domains to manage, and the section isn't
 * shown. Call only after the page has checked that the viewer is an admin.
 */
export async function loadDomainsSection(organizationId: string, params: Params): Promise<DomainsSectionData | null> {
  if (!isMultiTenant()) return null;
  const db = getOwnerDb();
  const [domains, entitlements, [org]] = await Promise.all([
    listDomains(db, organizationId),
    entitlementsFor(db, organizationId),
    db.select({ offer: organization.offer }).from(organization).where(eq(organization.id, organizationId)),
  ]);
  const cnameTarget = cnameTargetFor(domains, baseDomainFor(getEnv().platform, org?.offer));
  const wanted = one(params[DOMAIN_PARAM]);
  const open = wanted ? domains.find((d) => d.host === wanted) : undefined;
  const sheet: DomainsSectionData["sheet"] =
    one(params[DOMAINS_SHEET_PARAM]) === "add" ? { kind: "add" } : open ? { kind: "domain", domain: open, records: recordsFor(open, cnameTarget) } : null;
  return {
    domains,
    allowed: entitlements.customDomains,
    full: domains.filter((d) => d.kind === "custom").length >= MAX_CUSTOM_DOMAINS,
    cnameTarget,
    graceHours: GRACE_MS / 3_600_000,
    sheet,
  };
}
